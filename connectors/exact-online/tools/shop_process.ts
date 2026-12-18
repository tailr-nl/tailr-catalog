import { check, guid, matchLines, verified } from "./lib/shop";
import { exactDate, type Row } from "./lib/exact";

export default async function processInvoice(a: Row, ctx: any) {
  await verified(ctx, a, 20);
  await matchLines(ctx, a);
  const res = await ctx.request({method:"POST", path:"/" + a.division + "/salesinvoice/PrintedSalesInvoices",
    body:{InvoiceID:a.invoice_id, InvoiceDate:a.invoice_date + "T00:00:00", SendEmailToCustomer:false,
      SendInvoiceToCustomerPostbox:false, SendInvoiceViaPeppol:false, SendOutputBasedOnAccount:false}});
  const d = res.data?.d;
  check(ctx, d?.InvoiceID === a.invoice_id && guid(d.Document) && !d.DocumentCreationError
    && (d.DocumentCreationSuccess === true || d.DocumentCreationSuccess === "true"));
  const h = await verified(ctx, a, 50);
  check(ctx, Number.isSafeInteger(h.InvoiceNumber) && h.InvoiceNumber > 0 && exactDate(h.InvoiceDate) === a.invoice_date);
  return {invoice_id:h.InvoiceID, invoice_number:h.InvoiceNumber, document_id:d.Document};
}
