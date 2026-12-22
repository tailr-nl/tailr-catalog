import assert from "node:assert/strict";
import {registerHooks} from "node:module";

// Only the imported, unused accounting helpers depend on the sandbox Decimal.
const hook = registerHooks({resolve(name, context, next) {
  // The connector runtime resolves extensionless TypeScript imports.
  if (name.startsWith("./") && !name.endsWith(".ts")) return next(name + ".ts", context);
  return name === "@tailr/connector" ? {shortCircuit:true,url:"data:text/javascript,export class Decimal {}"} : next(name,context);
}});
const {default:draft} = await import("../connectors/exact-online/tools/shop_draft.ts");
const {default:processInvoice} = await import("../connectors/exact-online/tools/shop_process.ts");
const {default:pdf} = await import("../connectors/exact-online/tools/shop_pdf.ts");
const {default:customer} = await import("../connectors/exact-online/tools/shop_customer.ts");
const {default:item} = await import("../connectors/exact-online/tools/shop_item.ts");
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
