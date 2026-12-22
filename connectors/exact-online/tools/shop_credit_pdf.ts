import { exactDate, type Row } from "./lib/exact";
import { check, checks, guid } from "./lib/shop";
import { creditHeader, creditInput, headerMismatches } from "./lib/shop_credit";
import { linkedPdf } from "./shop_pdf";

/** The one linked PDF of a processed credit note, with the same checks as shop_invoice_pdf. */
export default async function creditPdf(a: Row, ctx: any) {
  creditInput(ctx, a, true);
  checks(ctx, "input", {
    document_id: guid(a.document_id),
    credit_number: Number.isSafeInteger(a.credit_number) && a.credit_number > 0
  });
  const h = await creditHeader(ctx, a);
  check(ctx, h, "pdf.credit.count");
  const wrong = headerMismatches(h!, a, 50);
  check(ctx, wrong.length === 0, "pdf." + wrong[0]);
  checks(ctx, "pdf.credit", { InvoiceNumber: h!.InvoiceNumber === a.credit_number, InvoiceDate: exactDate(h!.InvoiceDate) === a.credit_date });
  return { credit_id: a.credit_id, credit_number: h!.InvoiceNumber, document_id: a.document_id, ...await linkedPdf(ctx, a, a.credit_id) };
}
