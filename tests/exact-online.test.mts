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
// Exact returns DocumentCreationSuccess as text (Edm.String), in words we do not know.
const created = {InvoiceID:id(2),Document:id(3),DocumentCreationSuccess:"Document created"};
let printed:any = created;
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
    return {data:{d:printed}};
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
// The text in DocumentCreationSuccess never decides; the invoice, the document and the error message do.
const {DocumentCreationSuccess:_,...withoutText} = created;
for (const [answer,field] of [[created],[{...created,DocumentCreationSuccess:""}],[{...created,DocumentCreationSuccess:null}],[withoutText],
  [{...created,DocumentCreationError:""}],[{...created,DocumentCreationError:"layout"},"DocumentCreationError"],
  [{...created,Document:null},"Document"],[{InvoiceID:id(2),DocumentCreationSuccess:"Document created"},"Document"],
  [{...created,InvoiceID:id(8)},"InvoiceID"]] as [any,string?][]) {
  rows[0].Status = 20; posts.length = 1; printed = answer;
  if (field) await assert.rejects(processInvoice(a,ctx),conflict("process.response."+field));
  else assert.deepEqual(await processInvoice(a,ctx),{invoice_id:id(2),invoice_number:789,document_id:id(3)});
  assert.equal(posts.length,2);
}
printed = created;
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
  assert.deepEqual(await tool(input,master),tool===customer?{id:id(4),created:false,differs:[]}:{id:id(4),created:false});
  if(tool===customer) {
    // Zelfde mailadres, andere gegevens: gemeld en niets gewijzigd; hoofdletters en leestekens tellen niet
    assert.deepEqual((await tool({...input,name:"TEST.",city:"Brugge",postcode:"80 00"},master) as any).differs,["Postcode","City"]);
    const {vat_number:_v,...without} = input as any;
    assert.deepEqual((await tool(without,master) as any).differs,["VATNumber"]);
  }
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
      return {data:{d:{InvoiceID:upper(id(2)),Document:upper(id(3)),DocumentCreationSuccess:"Document created",...opts.printed}}};
    }
    if (r.path === "/123/system/Divisions") return results([{Code:123,Description:"Test",Currency:"EUR"}]);
    if (r.path === "/123/crm/Accounts") return results(opts.noAccount ? [] : [{ID:id(1),Code:"                 7"}]);
    assert.equal(r.query.$filter,"InvoiceID eq guid'"+id(2)+"'");
    if (r.path === "/123/salesinvoice/SalesInvoices") {
      if (opts.readError && state.writes.length) throw failure("source_error","down");
      return results(opts.missing ? [] : [state.header]);
    }
    assert.equal(r.path,"/123/salesinvoice/SalesInvoiceLines");
    if (opts.linesError && state.writes.length) throw failure("source_error","down");
    return results(opts.noLines ? [] : [{ID:id(7),InvoiceID:upper(id(2)),LineNumber:1,ItemCode:"ART ",Description:"Product",Quantity:2,AmountFC:10,VATCode:"2  ",
      ...opts.line,...(state.writes.length ? opts.lineAfter : {})}]);
  }};
  return {ctx,state};
}
const seen = {item_code:"ART",description:"Product",quantity:2,amount_excl_vat:10};
const input = {invoice_id:id(2),expected_account_code:"7",expected_invoice_date:"2026-01-02",expected_lines:[seen],expected_total_incl_vat:12.1};
{
  const {ctx,state} = processing();
  const r = await processSales({...input,invoice_id:upper(id(2))},ctx);
  assert.deepEqual(state.writes,[{method:"POST",path:PRINTED,body:{InvoiceID:id(2),InvoiceDate:"2026-01-02T00:00:00",
    SendEmailToCustomer:false,SendInvoiceToCustomerPostbox:false,SendInvoiceViaPeppol:false,SendOutputBasedOnAccount:false}}]);
  assert.deepEqual([r.processed,r.verified,r.mismatches],[true,true,[]]);
  assert.deepEqual([r.invoice_id,r.invoice_number,r.invoice_date,r.document_id,r.customer],[id(2),789,"2026-01-02",id(3),{id:upper(id(1))}]);
  assert.deepEqual([r.total_excl_vat,r.vat_amount,r.total_incl_vat],["10.00","2.10","12.10"]);
  assert.match(r.exact_url!,/SlsEntrySalesInvoice\.aspx/);
  // A second call finds a processed invoice and writes nothing.
  await fails(processSales(input,ctx),"conflict",/already processed/);
  assert.equal(state.writes.length,1);
}
// A text line without a quantity and amount is a zero line: the input only knows numbers.
{
  const empty = {ItemCode:null,Quantity:null,AmountFC:null}, shown = {description:"Product",quantity:0,amount_excl_vat:0};
  assert.equal((await processSales({...input,expected_lines:[shown]},processing({},{line:empty}).ctx)).verified,true);
  await fails(processSales(input,processing({},{line:empty}).ctx),"conflict",/line 1 item_code, line 1 quantity, line 1 amount_excl_vat/);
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
  // What the user has seen: customer, date and every line
  [{InvoiceTo:id(8)},{},{},"conflict",/^customer: .*not for customer 7/], [{},{noAccount:true},{},"not_found",/No customer/],
  [{InvoiceDate:exactDay("2026-01-05")},{},{},"conflict",/^invoice date: /], [{},{},{expected_lines:[seen,seen]},"conflict",/the number of lines/],
  [{},{line:{Quantity:3}},{},"conflict",/\(line 1 quantity\)/], [{},{line:{AmountFC:10.01}},{},"conflict",/\(line 1 amount_excl_vat\)/],
  [{},{line:{ItemCode:"X"}},{},"conflict",/\(line 1 item_code\)/], [{},{line:{Description:"Other"}},{},"conflict",/\(line 1 description\)/],
  [{AmountFC:-12.1},{},{expected_total_incl_vat:-12.1},"conflict",/negative total/],
  [{},{},{expected_account_code:undefined},"invalid_input",/expected_account_code/], [{},{},{expected_invoice_date:undefined},"invalid_input",/expected_invoice_date/],
  [{},{},{expected_lines:undefined},"invalid_input",/expected_lines/], [{},{},{expected_lines:[{...seen,price:1}]},"invalid_input",/unknown field/],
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
  [{after:{InvoiceTo:id(8)}},true,false,/^customer: not 7$/],
  [{lineAfter:{Quantity:3}},true,false,/^lines: line 1 quantity differs$/],
  [{linesError:true},true,false,/lines could not be read back/],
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

// A total below zero is no sales invoice; a discount line within a positive total still is one.
for (const tool of [previewSales,draftSales]) {
  const {ctx,state} = selling();
  await fails(tool({...sale,lines:[line,{...line,unit_price:-10.01}]},ctx),"invalid_input",/negative/);
  assert.equal(state.posts.length,0);
}
assert.equal((await previewSales({...sale,lines:[line,{...line,unit_price:-2}]},selling().ctx)).preview.total_excl_vat,"8.00");

// Two requests for the same new customer at the same moment: both write, and the one that reads back last stops.
{
  const records:any[] = [], waiting:(()=>void)[] = [];
  const ctx = {vars:{DIVISION:"123"}, fail(code:string,text:string){throw Object.assign(Error(text),{code})}, async request(r:any){
    if (r.method === "GET") {
      const data = structuredClone(records);
      if (!data.length) await new Promise<void>((go)=>{ waiting.push(go); if (waiting.length === 2) waiting.forEach((f)=>f()); });
      return {data:{d:{results:data}}};
    }
    records.push({...r.body,Division:123,ID:id(4+records.length)});
    return {data:{d:{ID:records.at(-1).ID}}};
  }};
  const person = {division:"123",email:"a@example.invalid",name:"Test",address:"Test 1",city:"Gent",postcode:"9000",country:"BE"};
  const results = await Promise.allSettled([customer(person,ctx),customer(person,ctx)]);
  assert.equal(records.length,2);
  const stopped = results.filter((r)=>r.status==="rejected") as PromiseRejectedResult[];
  assert.ok(stopped.length >= 1);
  for (const r of stopped) assert.match(r.reason.message,/another request created one at the same time/);
  await fails(customer(person,ctx),"conflict",/customer\.existing\.count/);
  assert.equal(records.length,2);
}

// --- shop_credit_*: one credit note for a whole shop invoice, for an app
const creditHook = registerHooks({resolve(name, context, next) {
  if (/^\.\.?\//.test(name) && !name.endsWith(".ts")) return next(name + ".ts", context);
  return name === "@tailr/connector" ? next(new URL("./connector-module.mts",import.meta.url).href,context) : next(name,context);
}});
const {default:creditDraft} = await import("../connectors/exact-online/tools/shop_credit_draft.ts");
const {default:creditProcess} = await import("../connectors/exact-online/tools/shop_credit_process.ts");
const {default:creditPdf} = await import("../connectors/exact-online/tools/shop_credit_pdf.ts");
creditHook.deregister();

const credit = {division:"123",reference:"456",account_id:id(1),invoice_id:id(2),invoice_number:789,total_cents:1205,vat_cents:209,
  credit_date:"2026-01-05"};
const made = {...credit,credit_id:id(6)};
const pdfInput = {...made,credit_number:790,document_id:id(3)};
function crediting(opts:any={}) {
  // A product line and a rounding line without an item: 3 x 3.3333 = 10.00 and 1 x -0.04.
  const invoice = {InvoiceID:upper(id(2)),Division:123,YourRef:"456",InvoiceNumber:789,Type:8020,Journal:"70 ",InvoiceTo:upper(id(1)),
    OrderedBy:upper(id(1)),Currency:"EUR",Status:50,AmountFC:12.05,VATAmountFC:2.09,InvoiceDate:exactDay("2026-01-02"),PaymentCondition:"30 ",...opts.invoice};
  const invoiceLines = opts.lines ?? [
    {ID:id(8),LineNumber:2,Item:null,GLAccount:upper(id(5)),Description:"Rounding",Quantity:1,UnitPrice:-0.04,VATCode:"2  ",AmountFC:-0.04,VATAmountFC:-0.01,...opts.line2},
    {ID:id(7),LineNumber:1,Item:upper(id(4)),GLAccount:upper(id(5)),Description:"Product",Quantity:3,UnitPrice:3.3333,VATCode:"2  ",AmountFC:10,VATAmountFC:2.1,...opts.line1}];
  const state = {headers:[invoice,...(opts.others ?? [])] as any[], lines:invoiceLines.map((l:any)=>({...l,InvoiceID:upper(id(2))})), writes:[] as any[], down:false};
  const ctx = {vars:{DIVISION:"123"}, fail(code:string,text:string){throw Object.assign(Error(text),{code})}, async request(r:any){
    const results = (data:any[])=>({data:{d:{results:data}}});
    if (r.method === "POST") {
      state.writes.push(r);
      if (opts.postError) throw Object.assign(Error("source timed out"),{code:"timeout"});
      if (opts.readError) state.down = true;
      if (r.path === "/123/salesinvoice/SalesInvoices") {
        const total = (k:string)=>Number(r.body.SalesInvoiceLines.reduce((n:number,l:any)=>n+(k==="VATAmountFC"?l[k]:Number((l.Quantity*l.UnitPrice).toFixed(2))),0).toFixed(2));
        const vat = total("VATAmountFC"), {SalesInvoiceLines,...head} = r.body;
        state.headers.push({...head,Division:123,InvoiceID:upper(id(6)),InvoiceNumber:null,Status:20,VATAmountFC:vat,AmountFC:Number((total("net")+vat).toFixed(2)),...opts.created});
        state.lines.push(...SalesInvoiceLines.map((l:any,i:number)=>({...l,ID:"line"+i,LineNumber:i+1,InvoiceID:upper(id(6)),AmountFC:Number((l.Quantity*l.UnitPrice).toFixed(2)),...(i?{}:opts.createdLine)})));
        return {data:{d:opts.noId ? {} : {InvoiceID:upper(id(6))}}};
      }
      assert.equal(r.path,PRINTED);
      Object.assign(state.headers.find((h:any)=>h.InvoiceID===upper(r.body.InvoiceID)),{Status:50,InvoiceNumber:790,InvoiceDate:exactDay("2026-01-05"),...opts.after});
      return {data:{d:{InvoiceID:upper(id(6)),Document:upper(id(3)),DocumentCreationSuccess:"Document created",...opts.printed}}};
    }
    assert.equal(r.method,"GET");
    if (state.down) throw Object.assign(Error("down"),{code:"source_error"});
    const f = r.query.$filter;
    if (r.path === "/123/salesinvoice/SalesInvoices") {
      if (f === "YourRef eq '456'") return results(state.headers.filter((h:any)=>h.YourRef==="456"));
      if (f === "InvoiceTo eq guid'"+id(1)+"' and (Type eq 8021 or Type eq 8024)") return results(state.headers.filter((h:any)=>h.Type!==8020 && h.InvoiceTo.toLowerCase()===id(1)));
      return results(state.headers.filter((h:any)=>f==="InvoiceID eq guid'"+h.InvoiceID.toLowerCase()+"'"));
    }
    if (r.path === "/123/salesinvoice/SalesInvoiceLines") return results(state.lines.filter((l:any)=>f==="InvoiceID eq guid'"+l.InvoiceID.toLowerCase()+"'"));
    if (r.path === "/123/documents/Documents") return results([{ID:upper(id(3)),FinancialTransactionEntryID:upper(opts.entry ?? id(6)),Account:upper(id(1))}]);
    if (r.path === "/123/documents/DocumentAttachments") return results([file]);
    assert.equal(r.path,"/docs/SysAttachment.aspx");
    return {size:11,data:Buffer.from("%PDF-\n%%EOF").toString("base64")};
  }};
  return {ctx,state};
}
const label = (text:string) => new RegExp("check: "+text.replace(/[[\].]/g,"\\$&")+"\\)$");
{
  const {ctx,state} = crediting();
  assert.deepEqual(await creditDraft(credit,ctx),{credit_id:id(6),verified:true,mismatches:[]});
  assert.deepEqual(state.writes,[{method:"POST",path:"/123/salesinvoice/SalesInvoices",body:{Type:8021,Journal:"70",OrderedBy:id(1),InvoiceTo:id(1),
    Currency:"EUR",YourRef:"456",Description:"Credit factuur 789, bestelling #456",Remarks:"Credit bij factuur 789",InvoiceDate:"2026-01-05T00:00:00",
    PaymentCondition:"30",SalesInvoiceLines:[
      {GLAccount:id(5),Description:"Product",Quantity:-3,UnitPrice:3.3333,VATCode:"2",VATAmountFC:-2.1,Item:id(4)},
      {GLAccount:id(5),Description:"Rounding",Quantity:-1,UnitPrice:-0.04,VATCode:"2",VATAmountFC:0.01}]}}]);
  await fails(creditDraft(credit,ctx),"conflict",label("draft.earlier.count"));                 // never a second one
  await fails(creditPdf(pdfInput,ctx),"conflict",label("pdf.credit.Status"));
  assert.deepEqual(await creditProcess(made,ctx),{credit_id:id(6),credit_number:790,document_id:id(3),processed:true,verified:true,mismatches:[]});
  assert.deepEqual(state.writes[1],{method:"POST",path:PRINTED,body:{InvoiceID:id(6),InvoiceDate:"2026-01-05T00:00:00",SendEmailToCustomer:false,
    SendInvoiceToCustomerPostbox:false,SendInvoiceViaPeppol:false,SendOutputBasedOnAccount:false}});
  await fails(creditProcess(made,ctx),"conflict",label("process.before.credit.Status"));
  assert.equal(state.writes.length,2);
  const r = await creditPdf(pdfInput,ctx);
  assert.deepEqual([r.credit_id,r.credit_number,r.document_id,r.attachment_id,r.size],[id(6),790,id(3),id(6),11]);
  await fails(creditPdf({...pdfInput,credit_number:791},ctx),"conflict",label("pdf.credit.InvoiceNumber"));
}
// Every refusal before the first write, with the field that was rejected.
const other = (change:any) => ({InvoiceID:upper(id(9)),Division:123,YourRef:"457",InvoiceNumber:780,Type:8021,Journal:"70",InvoiceTo:upper(id(1)),Status:50,...change});
for (const [opts,args,text] of [
  [{},{division:"999"},"input.division"], [{},{reference:"'x"},"input.reference"], [{},{credit_date:"2026-02-30"},"input.credit_date"],
  [{},{total_cents:-1205},"input.total_cents"], [{},{credit_id:id(6)},"input.credit_id"],
  [{},{total_cents:1206},"draft.invoice.AmountFC"], [{},{vat_cents:210},"draft.invoice.VATAmountFC"], [{},{invoice_number:788},"draft.invoice.InvoiceNumber"],
  [{},{account_id:id(8)},"draft.invoice.InvoiceTo"], [{},{invoice_id:id(8)},"draft.invoice.count"], [{},{credit_date:"2026-01-01"},"draft.invoice.InvoiceDate"],
  [{invoice:{Status:20}},{},"draft.invoice.Status"], [{invoice:{Type:8021}},{},"draft.invoice.Type"], [{invoice:{Journal:"71"}},{},"draft.invoice.Journal"],
  [{invoice:{AmountFC:null}},{},"draft.invoice.AmountFC"],
  [{others:[other({YourRef:"456",InvoiceTo:upper(id(8))})]},{},"draft.earlier.count"],                  // same order, whatever the customer
  [{others:[other({Remarks:"Credit bij factuur 789",Status:20})]},{},"draft.earlier.count"],            // by the invoice number, also a draft
  [{others:[other({Description:"Retour factuur 789",Type:8024})]},{},"draft.earlier.count"],
  [{others:[other({YourRef:"456",Type:8020})]},{},"draft.earlier.count"],
  [{lines:[]},{},"draft.lines.count"], [{line2:{AmountFC:-0.05}},{},"draft.lines[2].AmountFC"], [{line1:{VATAmountFC:null}},{},"draft.lines[1].VATAmountFC"],
  [{line1:{VATAmountFC:2.11}},{},"draft.lines.vat"], [{line1:{Quantity:4,AmountFC:13.33}},{},"draft.lines.net"], [{line1:{GLAccount:null}},{},"draft.lines[1].GLAccount"],
] as any[]) {
  const {ctx,state} = crediting(opts);
  await fails(creditDraft({...credit,...args},ctx),"conflict",label(text));
  assert.equal(state.writes.length,0);
}
{ // A credit note for another invoice of the same customer does not count
  const {ctx} = crediting({others:[other({Remarks:"Credit bij factuur 7890"})]});
  assert.equal((await creditDraft(credit,ctx)).verified,true);
}
// After the draft is written: never a failure, always an answer.
for (const [opts,verified,mismatches] of [
  [{created:{AmountFC:12.05}},false,["credit.AmountFC"]], [{created:{Type:8020}},false,["credit.Type"]],
  [{createdLine:{VATAmountFC:-2.11}},false,["credit.lines[1].VATAmountFC"]], [{createdLine:{GLAccount:id(8)}},false,["credit.lines[1].GLAccount"]],
  [{createdLine:{Quantity:3}},false,["credit.lines[1].Quantity"]], [{readError:true},null,["credit.read"]],
] as any[]) {
  assert.deepEqual(await creditDraft(credit,crediting(opts).ctx),{credit_id:id(6),verified,mismatches});
}
assert.deepEqual(await creditDraft(credit,crediting({noId:true}).ctx),{credit_id:null,verified:null,mismatches:["response.InvoiceID"]});
await fails(creditDraft(credit,crediting({postError:true}).ctx),"timeout");
// Processing: the same checks again, and the draft must still be the opposite of the invoice.
for (const [opts,change,text] of [
  [{created:{AmountFC:-12.06}},{},"process.before.credit.AmountFC"], [{createdLine:{UnitPrice:3.3334}},{},"process.before.credit.lines[1].UnitPrice"],
  [{},{credit_id:id(8)},"process.before.earlier.count"], [{},{credit_id:id(2)},"input.credit_id"], [{},{credit_id:undefined},"input.credit_id"],
] as any[]) {
  const {ctx,state} = crediting(opts);
  await creditDraft(credit,ctx);
  await fails(creditProcess({...made,...change},ctx),"conflict",label(text));
  assert.equal(state.writes.length,1);
}
{ // Someone credited the same invoice in the meantime
  const {ctx,state} = crediting();
  await creditDraft(credit,ctx);
  state.headers.push(other({Remarks:"Credit bij factuur 789"}));
  await fails(creditProcess(made,ctx),"conflict",label("process.before.earlier.count"));
  assert.equal(state.writes.length,1);
}
for (const [opts,expected] of [
  [{after:{Status:20}},{processed:null,verified:false,mismatches:["credit.Status"]}],
  [{after:{InvoiceNumber:null}},{credit_number:null,processed:true,verified:false,mismatches:["credit.InvoiceNumber"]}],
  [{after:{InvoiceDate:exactDay("2026-01-06")}},{processed:true,verified:false,mismatches:["credit.InvoiceDate"]}],
  [{after:{AmountFC:-12.06}},{processed:true,verified:false,mismatches:["credit.AmountFC"]}],
  [{printed:{Document:null}},{document_id:null,processed:true,verified:true,mismatches:[]}],
] as any[]) {
  const {ctx} = crediting(opts);
  await creditDraft(credit,ctx);
  assert.deepEqual(await creditProcess(made,ctx),{credit_id:id(6),credit_number:790,document_id:id(3),...expected});
}
{
  const {ctx,state} = crediting({});
  await creditDraft(credit,ctx);
  const request = ctx.request;
  ctx.request = async (r:any) => { const x = await request(r); if (r.path === PRINTED) state.down = true; return x; };
  assert.deepEqual(await creditProcess(made,ctx),{credit_id:id(6),credit_number:null,document_id:id(3),processed:null,verified:null,mismatches:["credit.read"]});
}
await fails(creditPdf({...pdfInput,credit_number:0},crediting().ctx),"conflict",label("input.credit_number"));
{ // The PDF of the invoice itself still works after it is credited; a second invoice is still refused.
  Object.assign(doc,{ID:id(3),FinancialTransactionEntryID:id(2),Account:id(1)});
  files=[file];
  rows.push({...rows[0],InvoiceID:id(8),Type:8021,AmountFC:-12.1,VATAmountFC:-2.1});
  assert.equal((await pdf(a,ctx)).size,11);
  await assert.rejects(processInvoice(a,ctx),conflict("process.before.invoice.count"));
  rows[1].Type = 8020;
  await assert.rejects(pdf(a,ctx),conflict("pdf.invoice.count"));
}
