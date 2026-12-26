import { byDateEntryLine, CODE, collect, divisionInfo, LINE_FIELDS, lineView, SIGN } from "./lib/exact";
import { has, inDivision, limitOf, numberFilter, periodFilter } from "./lib/lists";
import { findAccount } from "./lib/sales";

/** Losse boekingsregels met vaste zoekparameters, zonder naam en vrije tekst: de relatie als relatiecode. */
export default async function listTransactionLines(
  args: { start_date?: string; end_date?: string; gl_account_code?: string; journal_code?: string; account_code?: string; entry_number?: number; invoice_number?: number; status?: number; max_items?: number; division?: string },
  baseCtx: any,
) {
  const ctx = inDivision(baseCtx, args.division);
  const max = limitOf(ctx, args.max_items);
  const parts = [
    ...periodFilter(ctx, "Date", args.start_date, args.end_date),
    ...numberFilter(ctx, "EntryNumber", "entry_number", args.entry_number),
    ...numberFilter(ctx, "InvoiceNumber", "invoice_number", args.invoice_number),
  ];
  for (const [name, field] of [["gl_account_code", "GLAccountCode"], ["journal_code", "JournalCode"]] as const) {
    if (!has(args[name])) continue;
    if (!CODE.test(String(args[name]))) ctx.fail("invalid_input", `${name}: letters and digits only (max 20)`);
    parts.push(`${field} eq '${args[name]}'`);
  }
  if (!parts.length && !has(args.account_code)) ctx.fail("invalid_input", "Give at least one of start_date, end_date, gl_account_code, journal_code, account_code, entry_number or invoice_number");
  parts.push(...numberFilter(ctx, "Status", "status", args.status));
  if (has(args.account_code)) parts.push(`Account eq guid'${String((await findAccount(ctx, { account_code: args.account_code })).ID).toLowerCase()}'`);

  const source = await collect(ctx, "financialtransaction/TransactionLines", LINE_FIELDS, parts.join(" and "), { maxRows: 2000, maxPages: 40 });
  const lines = source.items.map(lineView).sort(byDateEntryLine);
  return {
    division: await divisionInfo(ctx),
    sign_convention: SIGN,
    lines: lines.slice(0, max),
    found: lines.length,
    returned: Math.min(lines.length, max),
    complete: source.complete && lines.length <= max,
    incomplete_reason: source.incompleteReason ?? (lines.length > max ? "max_items_reached" : null),
  };
}
