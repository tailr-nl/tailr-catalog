import assert from "node:assert/strict";
import {registerHooks} from "node:module";

const hook = registerHooks({resolve(name, context, next) {
  // The connector runtime resolves extensionless TypeScript imports.
  if (name.startsWith("./") && !name.endsWith(".ts")) return next(name + ".ts", context);
  return name === "@tailr/connector" ? next(new URL("./connector-module.mts",import.meta.url).href,context) : next(name,context);
}});
const {default:draft} = await import("../connectors/exact-online/tools/shop_draft.ts");
const {default:processInvoice} = await import("../connectors/exact-online/tools/shop_process.ts");
const {default:pdf} = await import("../connectors/exact-online/tools/shop_pdf.ts");
const {default:customer} = await import("../connectors/exact-online/tools/shop_customer.ts");
const {default:item} = await import("../connectors/exact-online/tools/shop_item.ts");
const {default:processSales} = await import("../connectors/exact-online/tools/process_sales_invoice.ts");
const {default:previewSales} = await import("../connectors/exact-online/tools/preview_sales_invoice.ts");
const {default:draftSales} = await import("../connectors/exact-online/tools/create_sales_invoice_draft.ts");
hook.deregister();
const id = (n:number) => "abcdef00-0000-4000-8000-00000000000"+n;
const a = {division:"123",reference:"456",account_id:id(1),invoice_id:id(2),invoice_number:789,
  document_id:id(3),order_date:"2026-01-01T22:00:00",invoice_date:"2026-01-02",total_cents:1210,vat_cents:210,
  lines:[{Item:id(4),GLAccount:id(5),Description:"Product",Quantity:3,UnitPrice:3.3333,VATCode:"2"}]};
let rows:any[] = [];
const posts:any[] = [];
const doc = {ID:id(3),FinancialTransactionEntryID:id(2),Account:id(1)};
const file = {ID:id(6),Document:id(3),FileName:"test.pdf",FileSize:11,Url:"https://start.exactonline.nl/docs/SysAttachment.aspx?ID="+id(6)};
let files = [file];
// Exact may pad codes with spaces; GUIDs may come back in upper case.
const upper = (v:string) => v.toUpperCase();
const exactLine = {...a.lines[0],Item:upper(id(4)),GLAccount:upper(id(5)),VATCode:"2  ",InvoiceID:upper(id(2)),LineNumber:1,ID:id(7)};
let lineRows:any[] = [exactLine];
const message = "Check the invoice, division, order reference and amounts in Exact before continuing.";
const conflict = (label:string) => ({message:"conflict: "+message+" (check: "+label+")"});
const ctx = {vars:{DIVISION:"123"}, fail(code:string,text:string){throw Error(code+": "+text)}, async request(r:any){
  if (r.method === "POST") {
    posts.push(r);
    if (r.path === "/123/salesinvoice/SalesInvoices") {
      rows = [{...r.body,Division:123,Status:20,InvoiceID:id(2),AmountFC:12.1,VATAmountFC:2.1}];
      return {data:{d:{InvoiceID:id(2)}}};
    }
    assert.equal(r.path,"/123/salesinvoice/PrintedSalesInvoices");
    assert.deepEqual(r.body,{InvoiceID:id(2),InvoiceDate:"2026-01-02T00:00:00",SendEmailToCustomer:false,
      SendInvoiceToCustomerPostbox:false,SendInvoiceViaPeppol:false,SendOutputBasedOnAccount:false});
    Object.assign(rows[0],{Status:50,InvoiceNumber:789,InvoiceDate:"/Date("+Date.UTC(2026,0,2)+")/"});
    return {data:{d:{InvoiceID:id(2),Document:id(3),DocumentCreationSuccess:true}}};
  }
  assert.equal(r.method,"GET");
  const results = (data:any[])=>({data:{d:{results:data}}});
  switch (r.path) {
    case "/123/salesinvoice/SalesInvoices": assert.equal(r.query.$filter,"YourRef eq '456'"); return results(rows);
    case "/123/salesinvoice/SalesInvoiceLines": return results(lineRows);
    case "/123/documents/Documents": return results([doc]);
    case "/123/documents/DocumentAttachments": return results(files);
    case "/docs/SysAttachment.aspx":
      assert.equal(r.responseType,"base64"); assert.equal(r.query.ID,id(6));
      return {size:11,data:Buffer.from("%PDF-\n%%EOF").toString("base64")};
    default: throw Error("unexpected request");
  }
}};
for (const [change,label] of [[{division:"999"},"input.division"],[{reference:"'x"},"input.reference"],
  [{total_cents:1200},"input.lines.net"],[{lines:[]},"input.lines"],
  [{lines:[a.lines[0],{...a.lines[0],VATCode:"1"}]},"input.lines[2].VATCode"]] as const){
  await assert.rejects(draft({...a,...change},ctx),conflict(label));
}
assert.equal(posts.length,0);
assert.equal((await draft(a,ctx)).invoice_id,id(2));
assert.deepEqual(posts[0].body.SalesInvoiceLines,a.lines);
await assert.rejects(draft(a,ctx),conflict("draft.existing.count"));
await assert.rejects(processInvoice({...a,vat_cents:211},ctx),conflict("process.before.invoice.VATAmountFC"));
await assert.rejects(processInvoice({...a,lines:[{...a.lines[0],GLAccount:id(8)}]},ctx),conflict("process.before.lines[1].GLAccount"));
assert.equal(posts.length,1);
// A real difference is still refused, in the draft and before processing, and the message names the field.
for (const [change,field] of [[{VATCode:"1  "},"VATCode"],[{VATCode:null},"VATCode"],[{GLAccount:upper(id(8))},"GLAccount"],
  [{Item:id(8)},"Item"],[{Item:null},"Item"],[{Quantity:2},"Quantity"],[{Quantity:null},"Quantity"],[{UnitPrice:3.3334},"UnitPrice"],
  [{Description:"Other"},"Description"],[{InvoiceID:id(8)},"InvoiceID"],[{LineNumber:2},"LineNumber"]] as const) {
  lineRows = [{...exactLine,...change}];
  await assert.rejects(processInvoice(a,ctx),conflict("process.before.lines[1]."+field));
  const saved = rows; rows = [];
  await assert.rejects(draft(a,ctx),conflict("draft.lines[1]."+field));
  rows = saved; posts.length = 1;
}
// A missing price is not a price of zero, and an unexpected item is not "no item".
const free = {...a,lines:[...a.lines,{GLAccount:id(5),Description:"Free",Quantity:1,UnitPrice:0,VATCode:"2"}]};
for (const [change,field] of [[{UnitPrice:null},"UnitPrice"],[{Item:id(4)},"Item"]] as const) {
  lineRows = [exactLine,{...free.lines[1],Item:null,InvoiceID:id(2),LineNumber:2,ID:id(9),...change}];
  await assert.rejects(processInvoice(free,ctx),conflict("process.before.lines[2]."+field));
}
lineRows = [];
await assert.rejects(processInvoice(a,ctx),conflict("process.before.lines.count"));
lineRows = [exactLine];
rows[0].Journal = "71";
await assert.rejects(processInvoice(a,ctx),conflict("process.before.invoice.Journal"));
rows[0].Journal = "70";
rows[0].OrderedBy = id(8);
await assert.rejects(processInvoice(a,ctx),conflict("process.before.invoice.OrderedBy"));
for (const k of ["InvoiceID","InvoiceTo","OrderedBy"]) rows[0][k] = upper(k==="InvoiceID"?id(2):id(1));
assert.equal(posts.length,1);
assert.equal((await processInvoice(a,ctx)).document_id,id(3));
await assert.rejects(processInvoice(a,ctx),conflict("process.before.invoice.Status"));
assert.equal(posts.length,2);
assert.equal((await pdf(a,ctx)).size,11);
Object.assign(doc,{ID:upper(id(3)),FinancialTransactionEntryID:upper(id(2)),Account:upper(id(1))});
files=[{...file,ID:upper(id(6)),Document:upper(id(3))}];
const read = await pdf(a,ctx);
assert.deepEqual([read.invoice_id,read.document_id,read.attachment_id],[id(2),id(3),id(6)]);
doc.FinancialTransactionEntryID=id(8);
await assert.rejects(pdf(a,ctx),conflict("pdf.document.FinancialTransactionEntryID"));
doc.FinancialTransactionEntryID=id(2);
files=[file,{...file,ID:id(8)}];
await assert.rejects(pdf(a,ctx),conflict("pdf.attachment.count"));
files=[{...file,Url:"https://example.invalid/"}];
await assert.rejects(pdf(a,ctx),conflict("pdf.attachment.Url"));

for (const [tool,resource,input] of [
  [customer,"crm/Accounts",{division:"123",email:"O'Neil@example.invalid",name:"Test",address:"Test 1",city:"Gent",postcode:"9000",country:"BE",vat_number:"BE123"}],
  [item,"logistics/Items",{division:"123",code:"A'1",description:"Proef"}]
] as const) {
  let records:any[] = [];
  let writes = 0;
  const master = {...ctx,async request(r:any){
    assert.equal(r.path,"/123/"+resource);
    if (r.method === "GET") {
      assert.equal(r.query.$filter,tool===customer?"Email eq 'o''neil@example.invalid'":"Code eq 'A''1'");
      return {data:{d:{results:records}}};
    }
    assert.equal(r.method,"POST");
    writes++;
    assert.equal(r.body.extra,undefined);
    if(tool===customer) assert.equal(r.body.Status,"C");
    else assert.equal(r.body.SalesVatCode,"2");
    records=[{...r.body,Division:123,ID:id(4)}];
    return {data:{d:{ID:id(4)}}};
  }};
  await assert.rejects(tool({...input,division:"124"},master),conflict("input.division"));
  assert.deepEqual(await tool({...input,extra:true},master),{id:id(4),created:true});
  assert.deepEqual(await tool(input,master),{id:id(4),created:false});
  records.push({...records[0],ID:id(5)});
  await assert.rejects(tool(input,master),conflict((tool===customer?"customer":"item")+".existing.count"));
  records.pop();
  records[0].Division=124;
  await assert.rejects(tool(input,master),conflict((tool===customer?"customer":"item")+".existing.Division"));
  assert.equal(writes,1);
}

// --- process_sales_invoice: a prepared draft, processed for good and never sent
const {fails} = await import("./mock.mts");
const exactDay = (iso:string) => "/Date("+Date.parse(iso+"T00:00:00Z")+")/";
const PRINTED = "/123/salesinvoice/PrintedSalesInvoices";
function processing(change:any={}, opts:any={}) {
  const state = {header:{InvoiceID:upper(id(2)),InvoiceNumber:null,InvoiceDate:exactDay("2026-01-02"),DueDate:exactDay("2026-02-01"),
    Type:8020,Status:20,InvoiceTo:upper(id(1)),InvoiceToName:"Test customer",Currency:"EUR",
    AmountFC:12.1,AmountFCExclVat:10,VATAmountFC:2.1,...change} as any, writes:[] as any[]};
  const failure = (code:string,message:string) => Object.assign(Error(message),{code});
  const ctx = {vars:{DIVISION:"123"}, fail(code:string,text:string){throw failure(code,text)}, async request(r:any){
    const results = (data:any[])=>({data:{d:{results:data}}});
    if (r.method !== "GET") {
      state.writes.push(r);
      if (opts.postError) throw failure("timeout","source timed out");
      Object.assign(state.header,{Status:50,InvoiceNumber:789},opts.after);
      return {data:{d:{InvoiceID:upper(id(2)),Document:upper(id(3)),DocumentCreationSuccess:"true",...opts.printed}}};
    }
    if (r.path === "/123/system/Divisions") return results([{Code:123,Description:"Test",Currency:"EUR"}]);
    assert.equal(r.query.$filter,"InvoiceID eq guid'"+id(2)+"'");
    if (r.path === "/123/salesinvoice/SalesInvoices") {
      if (opts.readError && state.writes.length) throw failure("source_error","down");
      return results(opts.missing ? [] : [state.header]);
    }
    assert.equal(r.path,"/123/salesinvoice/SalesInvoiceLines");
    return results(opts.noLines ? [] : [{ID:id(7),InvoiceID:upper(id(2)),LineNumber:1,AmountFC:10,VATCode:"2  "}]);
  }};
  return {ctx,state};
}
const input = {invoice_id:id(2),expected_total_incl_vat:12.1};
{
  const {ctx,state} = processing();
  const r = await processSales({...input,invoice_id:upper(id(2))},ctx);
  assert.deepEqual(state.writes,[{method:"POST",path:PRINTED,body:{InvoiceID:id(2),InvoiceDate:"2026-01-02T00:00:00",
    SendEmailToCustomer:false,SendInvoiceToCustomerPostbox:false,SendInvoiceViaPeppol:false,SendOutputBasedOnAccount:false}}]);
  assert.deepEqual([r.processed,r.verified,r.mismatches],[true,true,[]]);
  assert.deepEqual([r.invoice_id,r.invoice_number,r.invoice_date,r.document_id,r.customer.name],[id(2),789,"2026-01-02",id(3),"Test customer"]);
  assert.deepEqual([r.total_excl_vat,r.vat_amount,r.total_incl_vat],["10.00","2.10","12.10"]);
  assert.match(r.exact_url!,/SlsEntrySalesInvoice\.aspx/);
  // A second call finds a processed invoice and writes nothing.
  await fails(processSales(input,ctx),"conflict",/already processed/);
  assert.equal(state.writes.length,1);
}
// Every refusal before processing says what is wrong and writes nothing.
for (const [change,opts,args,code,re] of [
  [{Status:50},{},{},"conflict",/^status: .*already processed/], [{Status:10},{},{},"conflict",/^status: .*status 10/],
  [{Type:8021},{},{},"conflict",/^type: .*8021/], [{AmountFC:12.11},{},{},"conflict",/^total: /],
  [{AmountFC:12.104},{},{},"conflict",/^total: /], [{AmountFC:null},{},{},"conflict",/^total: /],
  [{InvoiceDate:null},{},{},"conflict",/^invoice date: /],
  [{},{missing:true},{},"not_found",/No sales invoice/], [{},{noLines:true},{},"conflict",/^lines: /],
  [{InvoiceID:id(8)},{},{},"not_found",/No sales invoice/],
  [{},{},{expected_total_incl_vat:12.09},"conflict",/^total: /], [{},{},{expected_total_incl_vat:12.101},"invalid_input",/2 decimals/],
  [{},{},{expected_total_incl_vat:undefined},"invalid_input",/expected_total_incl_vat/],
  [{},{},{invoice_id:"789"},"invalid_input",/invoice_id/], [{},{},{division:"999"},"invalid_input",/unknown field/],
] as any[]) {
  const {ctx,state} = processing(change,opts);
  await fails(processSales({...input,...args},ctx),code,re);
  assert.equal(state.writes.length,0);
}
// After the write a difference is reported in the answer, never as a failure that invites a retry.
for (const [opts,processed,verified,re] of [
  [{after:{AmountFC:12.2}},true,false,/^total incl\. VAT 12\.20, expected 12\.10$/],
  [{after:{InvoiceDate:exactDay("2026-01-05")}},true,false,/^invoice date 2026-01-05, expected 2026-01-02$/],
  [{after:{InvoiceNumber:null}},true,false,/^invoice number null/],
  [{after:{InvoiceNumber:0}},true,false,/^invoice number 0/],
  [{printed:{DocumentCreationError:"layout"}},true,false,/invoice document/],
  [{after:{Status:20}},null,false,/^status 20, expected 50/],
  [{readError:true},null,null,null],
] as any[]) {
  const {ctx,state} = processing({},opts);
  const r = await processSales(input,ctx);
  assert.equal(state.writes.length,1);
  assert.deepEqual([r.processed,r.verified],[processed,verified]);
  if (re) { assert.equal(r.mismatches.length,1); assert.match(r.mismatches[0]!,re); }
  assert.match(r.notes.join(" "),processed ? /invoice IS processed/ : /OUTCOME UNCERTAIN.*Do NOT process it again/);
}
// A failed write is passed on as it is: Tailr Core reports it as an uncertain write.
{
  const {ctx,state} = processing({},{postError:true});
  await fails(processSales(input,ctx),"timeout");
  assert.equal(state.writes.length,1);
}

// --- gl_account_code: the revenue account per line
function selling(opts:any={}) {
  const state = {created:null as any, posts:[] as any[], gets:[] as any[]};
  const ctx = {vars:{DIVISION:"123"}, fail(code:string,text:string){throw Object.assign(Error(text),{code})}, async request(r:any){
    const results = (data:any[])=>({data:{d:{results:data}}});
    if (r.method === "POST") {
      assert.equal(r.path,"/123/salesinvoice/SalesInvoices");
      state.posts.push(r); state.created = r.body;
      return {data:{d:{InvoiceID:upper(id(2))}}};
    }
    assert.equal(r.method,"GET");
    state.gets.push(r);
    switch (r.path) {
      case "/123/crm/Accounts": return results([{ID:upper(id(1)),Code:"                 7",Name:"Test customer"}]);
      case "/123/system/Divisions": return results([{Code:123,Description:"Test",Currency:"EUR"}]);
      case "/123/vat/VATCodes": return results([{ID:id(9),Code:"2  ",Percentage:0.21,Type:"E",VATTransactionType:"B",IsBlocked:false}]);
      case "/123/logistics/Items": return results([{ID:upper(id(4)),Code:"ART",Description:"Product",IsSalesItem:true,SalesVatCode:"2  ",
        GLRevenue:upper(id(5)),GLRevenueCode:"8000",GLRevenueDescription:"Revenue goods",...opts.item}]);
      case "/123/financial/GLAccounts":
        assert.equal(r.query.$filter,"Code eq '8100'");
        return results(opts.accounts ?? [{ID:upper(id(6)),Code:"8100 ",Description:"Revenue services",IsBlocked:false}]);
      case "/123/salesinvoice/SalesInvoices":
        return results(r.query.$filter.startsWith("InvoiceID") ? [{InvoiceID:upper(id(2)),Type:8020,Status:20,InvoiceDate:exactDay("2026-01-02"),
          AmountFC:24.2,AmountFCExclVat:20,VATAmountFC:4.2}] : []);
      case "/123/salesinvoice/SalesInvoiceLines":
        return results(state.created.SalesInvoiceLines.map((l:any,i:number)=>({ID:id(7+i),InvoiceID:upper(id(2)),LineNumber:i+1,ItemCode:"ART",
          VATCode:"2  ",AmountFC:10,VATAmountFC:2.1,GLAccount:upper(opts.booked ?? l.GLAccount ?? id(5)),GLAccountDescription:"Booked account"})));
      default: throw Error("unexpected request "+r.path);
    }
  }};
  return {ctx,state};
}
const line = {item_code:"ART",unit_price:10};
const sale = {account_code:"7",invoice_date:"2026-01-02",journal:"70",lines:[{...line,gl_account_code:"8100"},line]};
const itemDefault = {code:"8000",description:"Revenue goods",source:"item"};
{
  const {ctx,state} = selling();
  const {preview} = await previewSales(sale,ctx);
  assert.deepEqual(preview.lines.map((l:any)=>l.revenue_account),[{code:"8100",description:"Revenue services",source:"given"},itemDefault]);
  assert.equal(state.posts.length,0);
  const r = await draftSales(sale,ctx);
  assert.deepEqual([r.verified,r.mismatches],[true,[]]);
  // Only the line with a given account carries GLAccount; Exact picks the other one.
  assert.deepEqual(state.posts[0].body.SalesInvoiceLines,[
    {Item:id(4),Description:"Product",Quantity:1,UnitPrice:10,VATCode:"2  ",GLAccount:id(6)},
    {Item:id(4),Description:"Product",Quantity:1,UnitPrice:10,VATCode:"2  "}]);
}
{ // Exact booked another account than the one given: reported, for that line only
  const r = await draftSales(sale,selling({booked:id(8)}).ctx);
  assert.equal(r.verified,false);
  assert.deepEqual(r.mismatches,["line 1 revenue account Booked account, expected 8100 Revenue services"]);
}
for (const [accounts,code,re] of [
  [[],"not_found",/8100: no general ledger account/],
  [[{ID:id(6),Code:"8100"},{ID:id(8),Code:"8100"}],"conflict",/8100: more than one/],
  [[{ID:id(6),Code:"8100",IsBlocked:true}],"invalid_input",/8100: .*blocked/],
] as any[]) {
  for (const tool of [previewSales,draftSales]) {
    const {ctx,state} = selling({accounts});
    await fails(tool(sale,ctx),code,re);
    assert.equal(state.posts.length,0);
  }
}
for (const bad of ["81'00","",8100]) {
  const {ctx,state} = selling();
  await fails(draftSales({...sale,lines:[{...line,gl_account_code:bad as any}]},ctx),"invalid_input",/gl_account_code/);
  assert.equal(state.gets.length+state.posts.length,0);
}
{ // Without the field: no lookup, the same body as before, and no check on the account
  const {ctx,state} = selling({booked:id(8)});
  const r = await draftSales({...sale,lines:[line,line]},ctx);
  assert.equal(r.verified,true);
  assert.equal(state.gets.some((g:any)=>g.path.endsWith("GLAccounts")),false);
  assert.ok(state.posts[0].body.SalesInvoiceLines.every((l:any)=>!("GLAccount" in l)));
}
{ // An item without its own account: unknown, not a guess
  const {ctx} = selling({item:{GLRevenue:null,GLRevenueCode:null,GLRevenueDescription:null}});
  assert.equal((await previewSales({...sale,lines:[line]},ctx)).preview.lines[0]!.revenue_account,null);
}
