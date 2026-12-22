import { checks, guid, lower, matchLines, sameGuid, verified } from "./lib/shop";
import { exactDate, type Row } from "./lib/exact";

export default async function processInvoice(a: Row, ctx: any) {
  await verified(ctx, a, 20, "process.before");
  await matchLines(ctx, a, "process.before");
  const res = await ctx.request({method:"POST", path:"/" + a.division + "/salesinvoice/PrintedSalesInvoices",
    body:{InvoiceID:a.invoice_id, InvoiceDate:a.invoice_date + "T00:00:00", SendEmailToCustomer:false,
      SendInvoiceToCustomerPostbox:false, SendInvoiceViaPeppol:false, SendOutputBasedOnAccount:false}});
  const d = res.data?.d;
  const document_id = lower(d?.Document);
  // DocumentCreationSuccess is free text in Exact (Edm.String), not a yes or no, so it proves nothing and is not checked.
  checks(ctx, "process.response", {
    InvoiceID: sameGuid(d?.InvoiceID, a.invoice_id),
    Document: guid(document_id),
    DocumentCreationError: !d?.DocumentCreationError
  });
  const h = await verified(ctx, a, 50, "process.after");
  checks(ctx, "process.after.invoice", {
    InvoiceNumber: Number.isSafeInteger(h.InvoiceNumber) && h.InvoiceNumber > 0,
    InvoiceDate: exactDate(h.InvoiceDate) === a.invoice_date
  });
  return {invoice_id:a.invoice_id, invoice_number:h.InvoiceNumber, document_id};
}
