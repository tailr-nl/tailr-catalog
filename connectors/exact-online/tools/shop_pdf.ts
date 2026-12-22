import { collect, exactDate, type Row } from "./lib/exact";
import { check, checks, guid, lower, sameGuid, verified } from "./lib/shop";
import { downloadUrlProblem } from "./document_attachment";

export default async function pdf(a: Row, ctx: any) {
  const h = await verified(ctx, a, 50, "pdf", true);
  checks(ctx, "input", {
    document_id: guid(a.document_id),
    invoice_number: Number.isSafeInteger(a.invoice_number) && a.invoice_number > 0
  });
  checks(ctx, "pdf.invoice", {
    InvoiceNumber: h.InvoiceNumber === a.invoice_number,
    InvoiceDate: exactDate(h.InvoiceDate) === a.invoice_date
  });
  const file = await linkedPdf(ctx, a, a.invoice_id);
  return {invoice_id:a.invoice_id, invoice_number:h.InvoiceNumber, document_id:a.document_id, ...file};
}

/** The one PDF of the document that Exact made for this processed entry. Shared with shop_credit_pdf. */
export async function linkedPdf(ctx: any, a: Row, entry_id: string) {
  const docs = await collect(ctx, "documents/Documents", ["ID","FinancialTransactionEntryID","Account"],
    "ID eq guid'" + a.document_id + "'");
  checks(ctx, "pdf.document", {complete: docs.complete, count: docs.items.length === 1});
  const doc = docs.items[0]!;
  checks(ctx, "pdf.document", {
    ID: sameGuid(doc.ID, a.document_id),
    FinancialTransactionEntryID: sameGuid(doc.FinancialTransactionEntryID, entry_id),
    Account: sameGuid(doc.Account, a.account_id)
  });
  const list = await collect(ctx, "documents/DocumentAttachments", ["ID","Document","FileName","FileSize","Url"],
    "Document eq guid'" + a.document_id + "'");
  const files = list.items.filter(f => /\.pdf$/i.test(f.FileName));
  checks(ctx, "pdf.attachment", {complete: list.complete, count: files.length === 1});
  const file = files[0]!;
  const attachment_id = String(lower(file.ID));
  const host = String(ctx.vars.EXACT_HOST || "start.exactonline.nl").trim().toLowerCase();
  checks(ctx, "pdf.attachment", {
    Document: sameGuid(file.Document, a.document_id),
    ID: guid(attachment_id),
    FileSize: file.FileSize > 0 && file.FileSize <= 5242880,
    Url: !downloadUrlProblem(file.Url, host, attachment_id, a.division)
  });
  const res = await ctx.request({method:"GET", path:"/docs/SysAttachment.aspx", from:"origin",
    query:{ID:attachment_id,_Division_:a.division,Download:1}, responseType:"base64"});
  check(ctx, res.size === file.FileSize, "pdf.download.size");
  check(ctx, typeof res.data === "string" && res.data.startsWith("JVBERi0"), "pdf.download.data");
  return {attachment_id, size:res.size, pdf:res.data};
}
