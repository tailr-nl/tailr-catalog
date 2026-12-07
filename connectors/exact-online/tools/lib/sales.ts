import { Decimal } from "@tailr/connector";
import { collect, exactDate, GUID, money, type Row } from "./exact";

/**
 * Gedeelde hulpfuncties voor verkoopfacturen: klant opzoeken, factuur met regels lezen.
 */

export const INVOICE_FIELDS = [
  "InvoiceID", "InvoiceNumber", "InvoiceDate", "DueDate", "Type", "TypeDescription", "Status", "StatusDescription",
  "Journal", "JournalDescription", "InvoiceTo", "InvoiceToName", "OrderedBy", "OrderedByName", "Currency",
  "PaymentCondition", "PaymentConditionDescription", "Description", "YourRef", "Remarks",
  "AmountFC", "AmountFCExclVat", "VATAmountFC", "StarterSalesInvoiceStatusDescription", "Created", "Modified",
];

export const INVOICE_LINE_FIELDS = [
  "ID", "InvoiceID", "LineNumber", "Item", "ItemCode", "ItemDescription", "Description", "Quantity", "UnitPrice", "NetPrice",
  "AmountFC", "VATCode", "VATCodeDescription", "VATPercentage", "VATAmountFC", "GLAccount", "GLAccountDescription", "Notes",
];

export const STATUS = { 10: "draft", 20: "open_not_processed", 50: "processed" } as Record<number, string>;

/** Exact bewaart relatiecodes rechts uitgelijnd op 18 tekens. */
export function accountCodeFilter(code: string): string {
  return `Code eq '${code.padStart(18, " ")}'`;
}

export async function findAccount(ctx: any, args: { account_id?: string; account_code?: string }): Promise<Row> {
  const fields = ["ID", "Code", "Name", "Status", "IsSales", "Blocked", "PaymentConditionSales", "PaymentConditionSalesDescription", "SalesCurrency"];
  let filter: string;
  if (args.account_id) {
    const id = String(args.account_id).toLowerCase();
    if (!GUID.test(id)) ctx.fail("invalid_input", "account_id must be the GUID of a customer (see list_accounts)");
    filter = `ID eq guid'${id}'`;
  } else if (args.account_code !== undefined && args.account_code !== null && args.account_code !== "") {
    const code = String(args.account_code).trim();
    if (!/^[0-9A-Za-z]{1,18}$/.test(code)) ctx.fail("invalid_input", "account_code: the customer code in Exact, letters and digits only");
    filter = accountCodeFilter(code);
  } else {
    ctx.fail("invalid_input", "Give account_code (customer code in Exact) or account_id");
  }
  const r = await collect(ctx, "crm/Accounts", fields, filter!, { maxRows: 5, maxPages: 1 });
  if (r.items.length === 0) ctx.fail("not_found", "No customer with that code or id in this administration");
  if (r.items.length > 1) ctx.fail("invalid_input", "More than one account matches; use account_id");
  const a = r.items[0]!;
  return { ...a, Code: typeof a.Code === "string" ? a.Code.trim() : a.Code };
}

function num(value: unknown): Decimal | null {
  if (value === null || value === undefined || value === "") return null;
  return new Decimal(typeof value === "number" ? String(value) : String(value));
}

export function lineOut(l: Row) {
  const net = num(l.AmountFC);
  const vat = num(l.VATAmountFC);
  return {
    line_number: l.LineNumber ?? null,
    item_code: typeof l.ItemCode === "string" ? l.ItemCode.trim() : l.ItemCode ?? null,
    item_description: l.ItemDescription ?? null,
    description: l.Description ?? null,
    quantity: l.Quantity ?? null,
    unit_price: l.UnitPrice ?? null,
    amount_excl_vat: net ? money(net) : null,
    vat_code: typeof l.VATCode === "string" ? l.VATCode.trim() : l.VATCode ?? null,
    vat_code_description: l.VATCodeDescription ?? null,
    vat_percentage: l.VATPercentage ?? null,
    vat_amount: vat ? money(vat) : null,
    amount_incl_vat: net && vat ? money(net.plus(vat)) : null,
    gl_account_description: l.GLAccountDescription ?? null,
    notes: l.Notes ?? null,
  };
}

export function headerOut(h: Row) {
  const total = num(h.AmountFC);
  const excl = num(h.AmountFCExclVat);
  const vat = num(h.VATAmountFC);
  return {
    invoice_id: h.InvoiceID,
    invoice_number: h.InvoiceNumber ?? null,
    invoice_date: exactDate(h.InvoiceDate),
    due_date: exactDate(h.DueDate),
    type: h.Type ?? null,
    type_description: h.TypeDescription ?? null,
    status: h.Status ?? null,
    status_label: STATUS[h.Status] ?? "unknown",
    status_description: h.StatusDescription ?? null,
    payment_status: h.StarterSalesInvoiceStatusDescription ?? null,
    journal: h.Journal ?? null,
    customer: { id: h.InvoiceTo ?? null, name: h.InvoiceToName ?? null },
    ordered_by: { id: h.OrderedBy ?? null, name: h.OrderedByName ?? null },
    currency: h.Currency ?? null,
    payment_condition: h.PaymentCondition ?? null,
    payment_condition_description: h.PaymentConditionDescription ?? null,
    description: h.Description ?? null,
    your_ref: h.YourRef ?? null,
    remarks: h.Remarks ?? null,
    total_excl_vat: excl ? money(excl) : null,
    vat_amount: vat ? money(vat) : null,
    total_incl_vat: total ? money(total) : null,
  };
}

export async function readInvoice(ctx: any, invoiceId: string) {
  const h = await collect(ctx, "salesinvoice/SalesInvoices", INVOICE_FIELDS, `InvoiceID eq guid'${invoiceId}'`, { maxRows: 2, maxPages: 1 });
  if (h.items.length === 0) return null;
  const lines = await collect(ctx, "salesinvoice/SalesInvoiceLines", INVOICE_LINE_FIELDS, `InvoiceID eq guid'${invoiceId}'`, { maxRows: 500, maxPages: 10 });
  const sorted = [...lines.items].sort((a, b) => (a.LineNumber ?? 0) - (b.LineNumber ?? 0));
  return { header: h.items[0]!, lines: sorted, complete: lines.complete };
}

/** ISO-weken (maandag t/m zondag) waarvan de maandag in de gegeven maand valt. */
export function weeksOfMonth(month: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) return null;
  const out: { week: number; iso_year: number; monday: string; sunday: string }[] = [];
  for (let day = 1; day <= 31; day++) {
    const d = new Date(Date.UTC(year, mon - 1, day));
    if (d.getUTCMonth() !== mon - 1) break;
    if (d.getUTCDay() !== 1) continue;
    // ISO-week: de donderdag van deze week bepaalt het jaar
    const thursday = new Date(d.getTime() + 3 * 86_400_000);
    const isoYear = thursday.getUTCFullYear();
    const jan1 = Date.UTC(isoYear, 0, 1);
    const week = Math.floor((thursday.getTime() - jan1) / 86_400_000 / 7) + 1;
    out.push({ week, iso_year: isoYear, monday: d.toISOString().slice(0, 10), sunday: new Date(d.getTime() + 6 * 86_400_000).toISOString().slice(0, 10) });
  }
  return out;
}
