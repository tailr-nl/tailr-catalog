import { exactDate, type Row } from "./lib/exact";
import { check, guid, lower } from "./lib/shop";
import { creditHeader, creditInput, creditSource, headerMismatches, lineMismatches } from "./lib/shop_credit";

/**
 * Processes one draft credit note of a shop invoice for good, without sending it.
 *
 * Every refusal comes before the POST, with the same checks as the draft: nothing else may credit the invoice. After the
 * POST this never fails: `processed` is true when Exact says so and null when that could not be confirmed.
 */
export default async function creditProcess(a: Row, ctx: any) {
  creditInput(ctx, a, true);
  const { lines } = await creditSource(ctx, a, "process.before");
  const draft = await creditHeader(ctx, a);
  check(ctx, draft, "process.before.credit.count");
  const before = [...headerMismatches(draft!, a, 20), ...await lineMismatches(ctx, a, lines)];
  check(ctx, before.length === 0, "process.before." + before[0]);

  const res = await ctx.request({ method: "POST", path: `/${a.division}/salesinvoice/PrintedSalesInvoices`,
    body: { InvoiceID: a.credit_id, InvoiceDate: a.credit_date + "T00:00:00", SendEmailToCustomer: false,
      SendInvoiceToCustomerPostbox: false, SendInvoiceViaPeppol: false, SendOutputBasedOnAccount: false } });
  const document = lower(res?.data?.d?.Document);
  const out = { credit_id: a.credit_id, credit_number: null as number | null, document_id: guid(document) ? document as string : null };
  let h: Row | null = null;
  try {
    h = await creditHeader(ctx, a);
  } catch {
    h = null;
  }
  if (!h) return { ...out, processed: null, verified: null, mismatches: ["credit.read"] };
  const mismatches = headerMismatches(h, a, 50);
  if (Number.isSafeInteger(h.InvoiceNumber) && h.InvoiceNumber > 0) out.credit_number = h.InvoiceNumber;
  else mismatches.push("credit.InvoiceNumber");
  if (exactDate(h.InvoiceDate) !== a.credit_date) mismatches.push("credit.InvoiceDate");
  return { ...out, processed: h.Status === 50 ? true : null, verified: mismatches.length === 0, mismatches };
}
