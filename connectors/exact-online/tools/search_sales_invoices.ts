import { Decimal } from "@tailr/connector";
import { collect, divisionInfo, exactDate, money, salesInvoiceUrl, type Row } from "./lib/exact";
import { has, inDivision, limitOf, numberFilter, periodFilter } from "./lib/lists";
import { findAccount, STATUS } from "./lib/sales";

/** Verkoopfacturen zonder namen en vrije tekst: de klant als id. Zoeken met vaste parameters. */
const FIELDS = [
  "InvoiceID", "InvoiceNumber", "InvoiceDate", "DueDate", "Type", "TypeDescription", "Status", "Journal", "InvoiceTo", "OrderedBy",
  "Currency", "PaymentCondition", "YourRef", "AmountFC", "AmountFCExclVat", "VATAmountFC", "StarterSalesInvoiceStatusDescription",
];

const total = (v: unknown) => (v === null || v === undefined || v === "" ? null : money(new Decimal(String(v))));

export default async function searchSalesInvoices(
  args: { invoice_number?: number; your_ref?: string; account_code?: string; account_id?: string; start_date?: string; end_date?: string; status?: number; type?: number; max_items?: number; division?: string },
  baseCtx: any,
) {
  const ctx = inDivision(baseCtx, args.division);
  const max = limitOf(ctx, args.max_items);
  const parts = [...numberFilter(ctx, "InvoiceNumber", "invoice_number", args.invoice_number), ...periodFilter(ctx, "InvoiceDate", args.start_date, args.end_date)];
  if (has(args.your_ref)) {
    if (!/^[0-9A-Za-z ._/-]{1,40}$/.test(String(args.your_ref))) ctx.fail("invalid_input", "your_ref: letters, digits, spaces and . _ / - only (max 40)");
    parts.push(`YourRef eq '${args.your_ref}'`);
  }
  if (!parts.length && !has(args.account_code) && !has(args.account_id)) ctx.fail("invalid_input", "Give at least one of invoice_number, your_ref, account_code, account_id, start_date or end_date");
  parts.push(...numberFilter(ctx, "Status", "status", args.status), ...numberFilter(ctx, "Type", "type", args.type));
  if (has(args.account_code) || has(args.account_id)) parts.push(`InvoiceTo eq guid'${String((await findAccount(ctx, args)).ID).toLowerCase()}'`);

  const source = await collect(ctx, "salesinvoice/SalesInvoices", FIELDS, parts.join(" and "), { maxRows: 2000, maxPages: 40 });
  const invoices = source.items.map((h: Row) => ({
    invoice_id: h.InvoiceID,
    invoice_number: h.InvoiceNumber ?? null,
    invoice_date: exactDate(h.InvoiceDate),
    due_date: exactDate(h.DueDate),
    type: h.Type ?? null,
    type_description: h.TypeDescription ?? null,
    status: h.Status ?? null,
    status_label: STATUS[h.Status] ?? "unknown",
    payment_status: h.StarterSalesInvoiceStatusDescription ?? null,
    journal: h.Journal ?? null,
    customer_id: h.InvoiceTo ?? null,
    ordered_by_id: h.OrderedBy ?? null,
    currency: h.Currency ?? null,
    payment_condition: h.PaymentCondition ?? null,
    your_ref: h.YourRef ?? null,
    total_excl_vat: total(h.AmountFCExclVat),
    vat_amount: total(h.VATAmountFC),
    total_incl_vat: total(h.AmountFC),
    exact_url: salesInvoiceUrl(ctx, String(h.InvoiceID ?? "")),
  }));
  invoices.sort((a, b) => (b.invoice_date ?? "").localeCompare(a.invoice_date ?? "") || (b.invoice_number ?? 0) - (a.invoice_number ?? 0));
  return {
    division: await divisionInfo(ctx),
    invoices: invoices.slice(0, max),
    found: invoices.length,
    returned: Math.min(invoices.length, max),
    complete: source.complete && invoices.length <= max,
    incomplete_reason: source.incompleteReason ?? (invoices.length > max ? "max_items_reached" : null),
  };
}
