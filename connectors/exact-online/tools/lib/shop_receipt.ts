import { CODE, collect, dayNumber, divisionOf, exactDate, isoFromDay, type Row } from "./exact";
import { check, checks, guid, lower } from "./shop";

/**
 * One payout of a payment provider (such as Mollie) that settles shop invoices Exact does not match itself, for example
 * Klarna. Shared by shop_receipt_status, shop_receipt_book and shop_receipt_match, which are for an app only.
 *
 * The bookkeeping: Exact already has the total of the payments as one credit line on the clearing account. One general
 * journal entry moves it to the customers: debit clearing, credit receivables per invoice, and a cent of difference on
 * the difference account. After that the credit line and the invoice are matched per customer.
 *
 * - Every line of that entry carries the settlement id in its description. That is how the entry is found again.
 * - Amounts are whole eurocents. In Exact debit is positive and credit negative; in ReceivablesList an invoice is
 *   positive and a receipt negative.
 * - An open item is read from ReceivablesList, which also has entries with status 20. An invoice counts as matched only
 *   when both the invoice and our own credit line are gone from that list.
 */

export interface ReceiptLine { reference: string; invoice_number: number; account_code: string; received_cents: number; open_cents: number }
export type State = "ready" | "booked" | "done" | "closed_elsewhere" | "mismatch";

const MAX_LINES = 50;
/** Largest difference between an invoice and its payment, in cents (rounding of VAT). */
const MAX_DIFFERENCE = 2;
const FIELDS = ["ID", "EntryID", "EntryNumber", "LineNumber", "Date", "FinancialYear", "FinancialPeriod", "JournalCode", "GLAccountCode",
  "AmountDC", "Currency", "Account", "AccountCode", "InvoiceNumber", "YourRef", "Status"];
const OPEN_FIELDS = ["HID", "AccountCode", "Amount", "CurrencyCode", "EntryNumber", "InvoiceNumber", "JournalCode"];

/** Exact may pad codes with spaces, in front for a customer and behind for a journal. */
export const code = (v: unknown) => typeof v === "string" ? v.trim() : "";
const positive = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0;
const total = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Whole cents of an amount from Exact, or null. Never reads an absent amount as zero. */
export function toCents(v: unknown): number | null {
  if (typeof v !== "number" && !(typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v))) return null;
  const exact = Number(v) * 100;
  const cents = Math.round(exact);
  return Number.isSafeInteger(cents) && Math.abs(exact - cents) < 0.001 ? cents + 0 : null;
}

/** Cents as Exact wants them in XML: "100.01", "-0.05". */
export function decimal(cents: number): string {
  const n = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;
}

/** The fixed text on the clearing line; the other lines say more, but always with the same settlement id. */
export const entryText = (a: Row) => `Uitbetaling ${a.settlement_id}`;
const carries = (description: unknown, settlement: string) => typeof description === "string" && description.split(/[^A-Za-z0-9_]+/).includes(settlement);

/** The form of the input. Whether the content adds up is part of the state, not of this check. */
export function receiptInput(ctx: any, a: Row) {
  checks(ctx, "input", {
    division: a.division === divisionOf(ctx),
    settlement_id: typeof a.settlement_id === "string" && /^stl_[A-Za-z0-9]{4,32}$/.test(a.settlement_id),
    settled_on: dayNumber(a.settled_on) !== null,
    total_cents: positive(a.total_cents),
    lines: Array.isArray(a.lines) && a.lines.length > 0 && a.lines.length <= MAX_LINES
  });
  const codes = ["clearing_account", "receivable_account", "difference_account", "payment_journal", "sales_journal", "general_journal"];
  for (const name of codes) check(ctx, typeof a[name] === "string" && CODE.test(a[name]), "input." + name);
  check(ctx, new Set(codes.slice(0, 3).map((n) => a[n])).size === 3, "input.accounts");
  check(ctx, new Set(codes.slice(3).map((n) => a[n])).size === 3, "input.journals");
  a.lines.forEach((l: Row, i: number) => checks(ctx, `input.lines[${i + 1}]`, {
    reference: typeof l?.reference === "string" && /^[1-9]\d{0,9}$/.test(l.reference),
    invoice_number: positive(l?.invoice_number) && l.invoice_number <= 2147483647,
    account_code: typeof l?.account_code === "string" && CODE.test(l.account_code),
    received_cents: positive(l?.received_cents),
    // 0 is allowed: the invoice may have been closed by hand by now
    open_cents: Number.isSafeInteger(l?.open_cents) && l.open_cents >= 0
  }));
}

async function lines(ctx: any, step: string, filter: string, extra: string[] = []): Promise<Row[]> {
  const r = await collect(ctx, "financialtransaction/TransactionLines", [...FIELDS, ...extra], filter, { maxRows: 2000, maxPages: 40 });
  check(ctx, r.complete, step + ".complete");
  return r.items;
}

/** Difference line of the entry: positive (debit) when less was received than was open. */
export const difference = (a: Row) => total(a.lines.map((l: ReceiptLine) => l.open_cents)) - a.total_cents;

export interface Entry { id: string; number: number; date: string | null; year: number; period: number; status: number; lines: Row[] }

/** One entry with all its lines, or null. */
export async function readEntry(ctx: any, id: string): Promise<Entry | null> {
  const rows = await lines(ctx, "entry", `EntryID eq guid'${id}'`);
  const own = rows.filter((r) => lower(r.EntryID) === id);
  const first = own[0];
  return first ? { id, number: first.EntryNumber, date: exactDate(first.Date), year: first.FinancialYear, period: first.FinancialPeriod, status: first.Status, lines: own } : null;
}

/** Is this exactly the entry that belongs to the input? Lines of zero say nothing and do not count. */
export function sameEntry(a: Row, entry: Entry): boolean {
  const key = (gl: string, account: string, cents: number | null) => `${gl}|${gl === a.receivable_account ? account : ""}|${cents}`;
  const expected = [key(a.clearing_account, "", a.total_cents), ...a.lines.map((l: ReceiptLine) => key(a.receivable_account, l.account_code, -l.open_cents))];
  if (difference(a) !== 0) expected.push(key(a.difference_account, "", difference(a)));
  const actual = entry.lines.map((l) => ({ l, cents: toCents(l.AmountDC) })).filter(({ cents }) => cents !== 0);
  return positive(entry.number) && entry.date === a.settled_on
    && actual.every(({ l }) => code(l.JournalCode) === a.general_journal && l.Currency === "EUR" && l.EntryNumber === entry.number)
    && JSON.stringify(actual.map(({ l, cents }) => key(code(l.GLAccountCode), code(l.AccountCode), cents)).sort()) === JSON.stringify(expected.sort());
}

export interface Situation {
  state: State;
  reasons: string[];
  entry: Entry | null;
  clearing: { found: boolean; amount_cents: number | null };
  /** The credit line of the payout, for its financial year and period */
  clearingLine: Row | null;
  /** Per input line, in the same order */
  invoices: { line: ReceiptLine; row: Row | null; open_cents: number | null; matched: boolean }[];
}

/** Reads everything from Exact and says where this payout stands. Never writes. */
export async function situation(ctx: any, a: Row): Promise<Situation> {
  receiptInput(ctx, a);
  const wanted = a.lines as ReceiptLine[];
  const reasons = new Set<string>();
  const need = (ok: unknown, reason: string) => { if (!ok) reasons.add(reason); };
  need(total(wanted.map((l) => l.received_cents)) === a.total_cents, "total_differs");
  need(new Set(wanted.map((l) => l.invoice_number)).size === wanted.length && new Set(wanted.map((l) => l.reference)).size === wanted.length, "invoice_twice");
  // Two invoices of one customer would need two credit lines in one entry, which a MatchSet cannot tell apart
  need(new Set(wanted.map((l) => l.account_code)).size === wanted.length, "account_twice");

  const invoiceRows: Row[] = [];
  for (let i = 0; i < wanted.length; i += 10) {
    const numbers = wanted.slice(i, i + 10).map((l) => `InvoiceNumber eq ${l.invoice_number}`).join(" or ");
    invoiceRows.push(...await lines(ctx, "invoices", `(${numbers}) and GLAccountCode eq '${a.receivable_account}' and JournalCode eq '${a.sales_journal}'`));
  }
  const openList = await collect(ctx, "read/financial/ReceivablesList", OPEN_FIELDS, undefined, { maxRows: 3000, maxPages: 50 });
  check(ctx, openList.complete, "receivables.complete");
  const open = openList.items.map((r) => ({ account: code(r.AccountCode), journal: code(r.JournalCode), invoice: r.InvoiceNumber, entry: r.EntryNumber, currency: r.CurrencyCode, cents: toCents(r.Amount) }));
  check(ctx, open.every((o) => o.cents !== null), "receivables.Amount");

  const day = dayNumber(a.settled_on)!;
  const payout = (await lines(ctx, "clearing", `GLAccountCode eq '${a.clearing_account}' and JournalCode eq '${a.payment_journal}' and Date ge datetime'${a.settled_on}T00:00:00' and Date lt datetime'${isoFromDay(day + 1)}T00:00:00'`))
    .filter((l) => code(l.GLAccountCode) === a.clearing_account && code(l.JournalCode) === a.payment_journal && exactDate(l.Date) === a.settled_on && (toCents(l.AmountDC) ?? 0) < 0);
  const hits = payout.filter((l) => toCents(l.AmountDC) === -a.total_cents && l.Currency === "EUR");
  const shown = hits.length ? hits[0]! : payout.length === 1 ? payout[0]! : null;
  const clearing = { found: hits.length === 1, amount_cents: shown ? -toCents(shown.AmountDC)! : null };

  // Our own entry last, so that as little time as possible passes before a write. The text finds it on any date; the
  // clearing account also finds it when somebody changed the text, and shows a receipt that was booked by hand.
  const byText = await lines(ctx, "entry.text", `JournalCode eq '${a.general_journal}' and Description eq '${entryText(a)}'`, ["Description"]);
  const offsets = await lines(ctx, "entry.clearing", `GLAccountCode eq '${a.clearing_account}' and JournalCode eq '${a.general_journal}' and Date ge datetime'${a.settled_on}T00:00:00'`, ["Description"]);
  const ids = [...new Set([...byText, ...offsets].filter((l) => carries(l.Description, a.settlement_id)).map((l) => lower(l.EntryID)))];
  check(ctx, ids.every(guid), "entry.EntryID");
  need(ids.length <= 1, "entry_ambiguous");
  const entry = ids.length ? await readEntry(ctx, ids[0] as string) : null;
  check(ctx, !ids.length || entry, "entry.read");

  const invoices = wanted.map((line) => {
    const rows = invoiceRows.filter((r) => r.InvoiceNumber === line.invoice_number && code(r.JournalCode) === a.sales_journal && code(r.GLAccountCode) === a.receivable_account);
    need(rows.length > 0, "invoice_not_found");
    need(rows.length < 2, "invoice_ambiguous");
    const row = rows.length === 1 ? rows[0]! : null;
    if (!row) return { line, row, open_cents: null, matched: false };
    need(code(row.AccountCode) === line.account_code && guid(lower(row.Account)), "account_differs");
    need(code(row.YourRef) === line.reference, "reference_differs");
    need(row.Currency === "EUR", "currency");
    const items = open.filter((o) => o.journal === a.sales_journal && o.entry === row.EntryNumber);
    need(items.length < 2, "invoice_split");
    need(items.every((o) => o.account === code(row.AccountCode) && o.invoice === line.invoice_number && o.currency === "EUR"), "open_item_differs");
    const cents = total(items.map((o) => o.cents!));
    // The credit line and the MatchSet are for the whole invoice; what Exact wants for a rest is not documented
    if (items.length) need(cents === toCents(row.AmountDC), "invoice_partly_paid");
    const receipt = entry ? open.filter((o) => o.journal === a.general_journal && o.entry === entry.number && o.account === line.account_code) : [];
    if (entry) {
      need(!items.length || receipt.length === 1 && receipt[0]!.cents === -line.open_cents, "receipt_not_open");
      need(items.length || !receipt.length, "receipt_still_open");
    }
    return { line, row, open_cents: cents, matched: !items.length && !receipt.length };
  });

  const result = (state: State): Situation => ({ state: reasons.size ? "mismatch" : state, reasons: [...reasons].sort(), entry, clearing, clearingLine: clearing.found ? hits[0]! : null, invoices });
  if (!entry && invoices.every((i) => i.matched)) return result("closed_elsewhere");

  need(wanted.every((l) => l.open_cents > 0 && Math.abs(l.received_cents - l.open_cents) <= MAX_DIFFERENCE), "difference_too_large");
  need(invoices.every((i) => !i.open_cents || i.open_cents === i.line.open_cents), "open_amount_differs");
  if (entry) {
    need(sameEntry(a, entry), "entry_differs");
    return result(invoices.every((i) => i.matched) ? "done" : "booked");
  }
  need(!invoices.some((i) => i.matched), "invoice_closed");
  need(hits.length < 2, "clearing_ambiguous");
  need(hits.length || !payout.length, "clearing_amount_differs");
  need(payout.length, "clearing_not_found");
  // Booked by hand, but not matched yet: a second entry would count the money twice
  need(!offsets.some((l) => toCents(l.AmountDC) === a.total_cents && !/\bstl_[A-Za-z0-9]+/.test(String(l.Description ?? ""))), "clearing_already_offset");
  need(!open.some((o) => o.cents! < 0 && wanted.some((l) => l.account_code === o.account)), "account_has_open_credit");
  return result("ready");
}
