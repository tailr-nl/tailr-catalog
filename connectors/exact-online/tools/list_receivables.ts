import { amount, CODE, collect, dayNumber, divisionInfo, exactDate, money, type Row } from "./lib/exact";
import { has, inDivision, limitOf } from "./lib/lists";

/**
 * Openstaande posten van klanten (read/financial/ReceivablesList), zonder naam en vrije tekst: de klant
 * als relatiecode. Filteren gebeurt hier, zoals bij list_payables: de code staat in Exact met
 * voorloopspaties en een genegeerd filter zou een verkeerde lijst geven.
 */
const FIELDS = ["HID", "AccountCode", "Amount", "CurrencyCode", "DueDate", "EntryNumber", "InvoiceDate", "InvoiceNumber", "JournalCode", "JournalDescription", "YourRef"];

export default async function listReceivables(
  args: { account_code?: string; invoice_number?: number; start_date?: string; end_date?: string; due_before?: string; max_items?: number; division?: string },
  baseCtx: any,
) {
  const ctx = inDivision(baseCtx, args.division);
  const max = limitOf(ctx, args.max_items);
  const code = has(args.account_code) ? String(args.account_code).trim() : null;
  if (code !== null && !CODE.test(code)) ctx.fail("invalid_input", "account_code: letters and digits only (max 20)");
  if (has(args.invoice_number) && !Number.isInteger(args.invoice_number)) ctx.fail("invalid_input", "invoice_number must be a whole number");
  for (const name of ["start_date", "end_date", "due_before"] as const) if (has(args[name]) && dayNumber(args[name]) === null) ctx.fail("invalid_input", `${name} must be a valid date YYYY-MM-DD`);

  const source = await collect(ctx, "read/financial/ReceivablesList", FIELDS, undefined, { maxRows: 3000, maxPages: 50 });
  const items = source.items
    .map((r: Row) => ({
      account_code: String(r.AccountCode ?? "").trim() || null,
      invoice_number: Number.isInteger(r.InvoiceNumber) && r.InvoiceNumber > 0 ? (r.InvoiceNumber as number) : null,
      entry_number: r.EntryNumber ?? null,
      your_ref: r.YourRef ?? null,
      journal_code: typeof r.JournalCode === "string" ? r.JournalCode.trim() : null,
      journal_description: r.JournalDescription ?? null,
      invoice_date: exactDate(r.InvoiceDate),
      due_date: exactDate(r.DueDate),
      currency: r.CurrencyCode ?? null,
      amount: has(r.Amount) ? money(amount(r.Amount)) : null,
    }))
    // Een datum YYYY-MM-DD is als tekst te vergelijken
    .filter((i) =>
      (code === null || i.account_code === code) &&
      (!has(args.invoice_number) || i.invoice_number === args.invoice_number) &&
      (!has(args.start_date) || (i.invoice_date !== null && i.invoice_date >= args.start_date!)) &&
      (!has(args.end_date) || (i.invoice_date !== null && i.invoice_date < args.end_date!)) &&
      (!has(args.due_before) || (i.due_date !== null && i.due_date < args.due_before!)));
  items.sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || (a.invoice_number ?? 0) - (b.invoice_number ?? 0));
  return {
    division: await divisionInfo(ctx),
    items: items.slice(0, max),
    found: items.length,
    returned: Math.min(items.length, max),
    complete: source.complete && items.length <= max,
    incomplete_reason: source.incompleteReason ?? (items.length > max ? "max_items_reached" : null),
  };
}
