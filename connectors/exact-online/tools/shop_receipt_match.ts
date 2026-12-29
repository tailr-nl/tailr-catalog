import type { Row } from "./lib/exact";
import { check, sameGuid } from "./lib/shop";
import { code, decimal, situation, toCents, type Situation } from "./lib/shop_receipt";

/**
 * Matches the invoices of a booked payout that are still open: one MatchSet per invoice, the invoice against our own
 * credit line. The answer to the XML is never the proof; the open items are read again afterwards.
 *
 * An error on an upload is not caught, so nothing follows it. shop_receipt_status shows what was matched.
 */
export default async function receiptMatch(a: Row, ctx: any) {
  const before = await situation(ctx, a);
  if (before.state !== "booked" && before.state !== "done") ctx.fail("conflict", `Nothing was matched: the state is ${before.state}, not booked.${before.reasons.length ? ` (reasons: ${before.reasons.join(", ")})` : ""}`);
  const entry = before.entry!;
  check(ctx, sameGuid(a.entry_id, entry.id), "input.entry_id");
  if (before.state === "done") return answer(before, []);

  const messages: string[] = [];
  for (const { line, row, matched } of before.invoices) {
    if (matched) continue;
    const invoice = toCents(row!.AmountDC)!;
    const result = await ctx.call("shop_receipt_match_set", {
      division: a.division, gl_account: a.receivable_account, account_code: line.account_code,
      invoice_year: String(row!.FinancialYear), invoice_period: String(row!.FinancialPeriod), invoice_journal: code(row!.JournalCode),
      invoice_entry: String(row!.EntryNumber), invoice_amount: decimal(invoice),
      receipt_year: String(entry.year), receipt_period: String(entry.period), receipt_journal: a.general_journal,
      receipt_entry: String(entry.number), receipt_amount: decimal(-invoice)
    });
    messages.push(...descriptions(result));
  }
  return answer(await situation(ctx, a), messages);
}

const answer = (s: Situation, messages: string[]) => ({
  verified: s.state === "done",
  lines: s.invoices.map((i) => ({ reference: i.line.reference, invoice_number: i.line.invoice_number, matched: i.matched })),
  messages: [...new Set(messages)].slice(0, 50)
});

/** The texts of the messages in the answer of Exact. Tailr Core leaves out XML attributes, so the kind of message is unknown. */
function descriptions(value: any): string[] {
  const list = value?.eExact?.Messages?.Message;
  return (Array.isArray(list) ? list : [list]).map((m) => m?.Description).filter((d) => typeof d === "string" || typeof d === "number").map((d) => String(d).replace(/\s+/g, " ").trim().slice(0, 300)).filter(Boolean);
}
