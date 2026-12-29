import type { Row } from "./lib/exact";
import { situation } from "./lib/shop_receipt";

/** Where one payout stands in Exact: ready, booked, done, closed elsewhere, or a mismatch with fixed reasons. Reads only. */
export default async function receiptStatus(a: Row, ctx: any) {
  const s = await situation(ctx, a);
  return {
    division: a.division,
    settlement_id: a.settlement_id,
    state: s.state,
    entry: s.entry && { entry_id: s.entry.id, entry_number: s.entry.number, date: s.entry.date, status: s.entry.status },
    clearing: s.clearing,
    lines: s.invoices.map((i) => ({ reference: i.line.reference, invoice_number: i.line.invoice_number, open_cents: i.open_cents, matched: i.matched })),
    reasons: s.reasons
  };
}
