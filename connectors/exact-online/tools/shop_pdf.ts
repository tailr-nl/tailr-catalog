import { collect, exactDate, type Row } from "./lib/exact";
import { check, guid, verified } from "./lib/shop";
import { downloadUrlProblem } from "./document_attachment";

export default async function pdf(a: Row, ctx: any) {
  const h = await verified(ctx, a, 50);
  check(ctx, guid(a.document_id) && Number.isSafeInteger(a.invoice_number) && a.invoice_number > 0
    && h.InvoiceNumber === a.invoice_number && exactDate(h.InvoiceDate) === a.invoice_date);
  const docs = await collect(ctx, "documents/Documents", ["ID","FinancialTransactionEntryID","Account"],
    "ID eq guid'" + a.document_id + "'");
  const doc = docs.items[0]!;
  check(ctx, docs.complete && docs.items.length === 1 && doc.ID === a.document_id
    && doc.FinancialTransactionEntryID === h.InvoiceID && doc.Account === a.account_id);
  const list = await collect(ctx, "documents/DocumentAttachments", ["ID","Document","FileName","FileSize","Url"],
    "Document eq guid'" + doc.ID + "'");
  const files = list.items.filter(f => /\.pdf$/i.test(f.FileName));
  const file = files[0]!;
  const host = String(ctx.vars.EXACT_HOST || "start.exactonline.nl").trim().toLowerCase();
  check(ctx, list.complete && files.length === 1 && file.Document === doc.ID && guid(file.ID)
    && file.FileSize > 0 && file.FileSize <= 5242880 && !downloadUrlProblem(file.Url, host, file.ID, a.division));
  const res = await ctx.request({method:"GET", path:"/docs/SysAttachment.aspx", from:"origin",
    query:{ID:file.ID,_Division_:a.division,Download:1}, responseType:"base64"});
  check(ctx, res.size === file.FileSize && typeof res.data === "string" && res.data.startsWith("JVBERi0"));
  return {invoice_id:h.InvoiceID, invoice_number:h.InvoiceNumber, document_id:doc.ID,
    attachment_id:file.ID, size:res.size, pdf:res.data};
}
