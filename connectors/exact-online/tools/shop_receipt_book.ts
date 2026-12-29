import { collect, type Row } from "./lib/exact";
import { check, guid, lower } from "./lib/shop";
import { code, difference, entryText, readEntry, receiptInput, sameEntry, situation, type ReceiptLine } from "./lib/shop_receipt";

/**
 * Books one general journal entry for a payout: exactly one POST with all lines, and then reads it back.
 *
 * Every refusal comes before the POST. An error on the POST itself is not caught: Tailr Core reports it as an uncertain
 * write and blocks the same call. shop_receipt_status then shows whether the entry exists.
 */
export default async function receiptBook(a: Row, ctx: any) {
  const accounts = await prepare(ctx, a);
  const s = await situation(ctx, a);
  if (s.state !== "ready") ctx.fail("conflict", `Nothing was booked: the state is ${s.state}, not ready.${s.reasons.length ? ` (reasons: ${s.reasons.join(", ")})` : ""}`);

  const { FinancialYear, FinancialPeriod } = s.clearingLine!;
  check(ctx, Number.isSafeInteger(FinancialYear) && Number.isSafeInteger(FinancialPeriod), "book.period");

  const line = (gl: string, cents: number, Description: string, Account?: unknown) =>
    ({ GLAccount: accounts[gl], AmountFC: cents / 100, Date: a.settled_on + "T00:00:00", Description, ...(Account ? { Account } : {}) });
  const gap = difference(a);
  const res = await ctx.request({ method: "POST", path: `/${a.division}/generaljournalentry/GeneralJournalEntries`, body: {
    JournalCode: a.general_journal,
    Currency: "EUR",
    // The same year and period as the payout itself, so Exact does not choose the current period
    FinancialYear,
    FinancialPeriod,
    GeneralJournalEntryLines: [
      line(a.clearing_account, a.total_cents, entryText(a)),
      ...s.invoices.map(({ line: l, row }: { line: ReceiptLine; row: Row | null }) => line(a.receivable_account, -l.open_cents, `Bestelling ${l.reference}, ${a.settlement_id}`, lower(row!.Account))),
      ...(gap ? [line(a.difference_account, gap, `Betalingsverschil ${a.settlement_id}`)] : [])
    ]
  } });

  const after = (ok: unknown, label: string) => { if (!ok) ctx.fail("conflict", `The entry was sent to Exact, but it could not be confirmed. Do not book again; read shop_receipt_status and look in Exact. (check: book.after.${label})`); };
  const id = lower(res?.data?.d?.EntryID);
  after(guid(id), "EntryID");
  const entry = await readEntry(ctx, id as string);
  after(entry, "entry");
  after(sameEntry(a, entry!), "lines");
  return { verified: true, entry_id: entry!.id, entry_number: entry!.number, entry_date: entry!.date, financial_year: entry!.year, financial_period: entry!.period };
}

/** The ids of the ledger accounts, and whether this journal and these accounts can hold the entry as we mean it. */
async function prepare(ctx: any, a: Row): Promise<Record<string, unknown>> {
  receiptInput(ctx, a);
  const journals = await collect(ctx, "financial/Journals", ["ID", "Code", "Type", "IsBlocked", "AllowVAT"], `Code eq '${a.general_journal}'`, { maxRows: 5, maxPages: 1 });
  const journal = journals.items.filter((j) => code(j.Code) === a.general_journal);
  check(ctx, journal.length === 1 && journal[0]!.Type === 90 && journal[0]!.IsBlocked !== true, "book.journal");
  const used = [a.clearing_account, a.receivable_account, ...(difference(a) ? [a.difference_account] : [])];
  const found = await collect(ctx, "financial/GLAccounts", ["ID", "Code", "Type", "IsBlocked", "VATCode"], `(${used.map((c) => `Code eq '${c}'`).join(" or ")})`, { maxRows: 10, maxPages: 1 });
  const out: Record<string, unknown> = {};
  for (const c of used) {
    const rows = found.items.filter((g) => code(g.Code) === c);
    check(ctx, rows.length === 1 && guid(lower(rows[0]!.ID)) && rows[0]!.IsBlocked !== true, "book.account." + c);
    // 20 = accounts receivable: only such an account has open items per customer
    check(ctx, c !== a.receivable_account || rows[0]!.Type === 20, "book.account.type");
    // Exact adds a VAT line by itself when the journal has VAT and the account has a VAT code
    check(ctx, journal[0]!.AllowVAT === false || ["", "0"].includes(code(rows[0]!.VATCode)), "book.account.vat");
    out[c] = lower(rows[0]!.ID);
  }
  return out;
}
