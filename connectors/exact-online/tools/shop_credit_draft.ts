import { type Row } from "./lib/exact";
import { remarkFor } from "./lib/credit";
import { guid, lower } from "./lib/shop";
import { creditHeader, creditInput, creditSource, headerMismatches, lineMismatches } from "./lib/shop_credit";

/**
 * One draft credit note (type 8021, status open) for a whole processed shop invoice.
 *
 * Every refusal comes before the POST. After it this never fails: `verified` is true when the draft in Exact is the
 * exact opposite of the invoice, false when it differs (see `mismatches`), and null when it could not be read back.
 */
export default async function creditDraft(a: Row, ctx: any) {
  creditInput(ctx, a);
  const { invoice, lines } = await creditSource(ctx, a, "draft");
  const body: Row = {
    Type: 8021, Journal: "70", OrderedBy: a.account_id, InvoiceTo: a.account_id, Currency: "EUR", YourRef: a.reference,
    Description: `Credit factuur ${a.invoice_number}, bestelling #${a.reference}`, Remarks: remarkFor(a.invoice_number),
    InvoiceDate: a.credit_date + "T00:00:00", SalesInvoiceLines: lines.map((l) => l.body)
  };
  if (typeof invoice.PaymentCondition === "string" && invoice.PaymentCondition.trim()) body.PaymentCondition = invoice.PaymentCondition.trim();
  const res = await ctx.request({ method: "POST", path: `/${a.division}/salesinvoice/SalesInvoices`, body });
  const id = lower(res?.data?.d?.InvoiceID);
  if (!guid(id)) return { credit_id: null, verified: null, mismatches: ["response.InvoiceID"] };
  const credit = { ...a, credit_id: id as string };
  try {
    const h = await creditHeader(ctx, credit);
    if (!h) return { credit_id: credit.credit_id, verified: null, mismatches: ["credit.count"] };
    const mismatches = [...headerMismatches(h, credit, 20), ...await lineMismatches(ctx, credit, lines)];
    return { credit_id: credit.credit_id, verified: mismatches.length === 0, mismatches };
  } catch {
    return { credit_id: credit.credit_id, verified: null, mismatches: ["credit.read"] };
  }
}
