import { Decimal } from "@tailr/connector";
import { collect, dayNumber, divisionOf, exactDate, sum, type Row } from "./exact";
import { refersTo } from "./credit";
import { dec, round2 } from "./plan";
import { check, checks, CREDIT_TYPES, guid, SAME, sameGuid } from "./shop";

/**
 * The credit note for one whole, processed shop invoice. Shared by shop_credit_draft, shop_credit_process and
 * shop_credit_pdf, which are for an app only.
 *
 * A credit note is a SalesInvoice of type 8021 with negative quantities (see lib/credit). The lines come from the
 * invoice in Exact, not from the caller: every line, including a discount or rounding line without an item, with the
 * opposite quantity and VAT. If anything already credits this invoice, nothing is written: this never credits a rest.
 */

const HEADER = ["InvoiceID", "Division", "YourRef", "InvoiceNumber", "Type", "Journal", "InvoiceTo", "OrderedBy", "Currency", "Status",
  "AmountFC", "VATAmountFC", "InvoiceDate", "Description", "Remarks", "PaymentCondition"];
const LINE = ["ID", "InvoiceID", "LineNumber", "Item", "GLAccount", "Description", "Quantity", "UnitPrice", "VATCode", "AmountFC", "VATAmountFC"];

const cents = (v: number) => dec(v).div(100);
/** Exact gives numbers. Anything else is not an amount, and never counts as zero. */
const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v));
const same = (v: unknown, expected: Decimal) => number(v) && dec(v as number).eq(expected);
const code = (v: unknown) => typeof v === "string" ? v.trim() : v;

export interface CreditLine {
  body: Row;
  net: Decimal;
  vat: Decimal;
}

export function creditInput(ctx: any, a: Row, credit = false) {
  checks(ctx, "input", {
    division: a.division === divisionOf(ctx),
    reference: typeof a.reference === "string" && /^[1-9]\d{0,9}$/.test(a.reference),
    account_id: guid(a.account_id),
    invoice_id: guid(a.invoice_id),
    invoice_number: Number.isSafeInteger(a.invoice_number) && a.invoice_number > 0,
    total_cents: Number.isSafeInteger(a.total_cents) && a.total_cents > 0,
    vat_cents: Number.isSafeInteger(a.vat_cents) && a.vat_cents >= 0 && a.vat_cents < a.total_cents,
    credit_date: dayNumber(a.credit_date) !== null,
    credit_id: credit ? guid(a.credit_id) && !sameGuid(a.credit_id, a.invoice_id) : a.credit_id === undefined
  });
}

/** What a header must say, for the invoice (sign 1) and for the credit note (sign -1). */
function header(h: Row, a: Row, sign: 1 | -1, status: number): Row {
  return {
    Status: h.Status === status,
    Division: String(h.Division) === a.division,
    YourRef: h.YourRef === a.reference,
    Type: h.Type === (sign === 1 ? 8020 : 8021),
    Journal: code(h.Journal) === "70",
    InvoiceTo: sameGuid(h.InvoiceTo, a.account_id),
    OrderedBy: sameGuid(h.OrderedBy, a.account_id),
    Currency: h.Currency === "EUR",
    AmountFC: same(h.AmountFC, cents(sign * a.total_cents)),
    VATAmountFC: same(h.VATAmountFC, cents(sign * a.vat_cents))
  };
}

async function readLines(ctx: any, id: string) {
  const r = await collect(ctx, "salesinvoice/SalesInvoiceLines", LINE, `InvoiceID eq guid'${id}'`);
  return { complete: r.complete, items: r.items.sort((x, y) => (x.LineNumber ?? 0) - (y.LineNumber ?? 0)) };
}

/**
 * Reads the invoice and its lines, and makes sure that nothing else is booked under this order or credits this invoice
 * (apart from `a.credit_id`, the credit note at hand). Returns the lines the credit note must have.
 */
export async function creditSource(ctx: any, a: Row, step: string) {
  const opts = { maxRows: 300, maxPages: 5 };
  const byRef = await collect(ctx, "salesinvoice/SalesInvoices", HEADER, `YourRef eq '${a.reference}'`, opts);
  const byCustomer = await collect(ctx, "salesinvoice/SalesInvoices", HEADER,
    `InvoiceTo eq guid'${a.account_id}' and (${CREDIT_TYPES.map((t) => "Type eq " + t).join(" or ")})`, opts);
  check(ctx, byRef.complete && byCustomer.complete, step + ".invoice.complete");
  const own = byRef.items.filter((h) => sameGuid(h.InvoiceID, a.invoice_id));
  check(ctx, own.length === 1, step + ".invoice.count");
  const invoice = own[0]!;
  const date = exactDate(invoice.InvoiceDate);
  checks(ctx, step + ".invoice", {
    ...header(invoice, a, 1, 50),
    InvoiceNumber: invoice.InvoiceNumber === a.invoice_number,
    InvoiceDate: date !== null && date <= a.credit_date
  });
  const other = [...byRef.items, ...byCustomer.items.filter((h) => refersTo(h, a.invoice_number, a.reference))]
    .filter((h) => !sameGuid(h.InvoiceID, a.invoice_id) && !(a.credit_id && sameGuid(h.InvoiceID, a.credit_id)));
  check(ctx, other.length === 0, step + ".earlier.count");

  const read = await readLines(ctx, a.invoice_id);
  checks(ctx, step + ".lines", { complete: read.complete, count: read.items.length > 0 && read.items.length <= 50 });
  const lines = read.items.map((l, i): CreditLine => {
    checks(ctx, `${step}.lines[${i + 1}]`, {
      LineNumber: l.LineNumber === i + 1,
      Item: l.Item === null || l.Item === undefined || guid(String(l.Item).toLowerCase()),
      GLAccount: typeof l.GLAccount === "string" && guid(l.GLAccount.toLowerCase()),
      Description: typeof l.Description === "string",
      Quantity: number(l.Quantity) && !dec(l.Quantity).eq(0),
      UnitPrice: number(l.UnitPrice),
      VATCode: typeof l.VATCode === "string" && l.VATCode.trim(),
      VATAmountFC: number(l.VATAmountFC)
    });
    const net = round2(dec(l.UnitPrice).times(dec(l.Quantity)));
    // A discount outside the unit price: the credit note would not come out at the same amount.
    check(ctx, same(l.AmountFC, net), `${step}.lines[${i + 1}].AmountFC`);
    const vat = dec(l.VATAmountFC).neg();
    const body: Row = {
      GLAccount: l.GLAccount.toLowerCase(), Description: l.Description, Quantity: -Number(l.Quantity),
      UnitPrice: Number(l.UnitPrice), VATCode: l.VATCode.trim(), VATAmountFC: vat.toNumber()
    };
    if (l.Item) body.Item = String(l.Item).toLowerCase();
    return { body, net: net.neg(), vat };
  });
  checks(ctx, step + ".lines", {
    net: sum(lines.map((l) => l.net)).eq(cents(a.vat_cents - a.total_cents)),
    vat: sum(lines.map((l) => l.vat)).eq(cents(-a.vat_cents))
  });
  return { invoice, lines };
}

/** The header of the credit note, or null when there is not exactly one. */
export async function creditHeader(ctx: any, a: Row) {
  const r = await collect(ctx, "salesinvoice/SalesInvoices", HEADER, `InvoiceID eq guid'${a.credit_id}'`, { maxRows: 2, maxPages: 1 });
  return r.complete && r.items.length === 1 && sameGuid(r.items[0]!.InvoiceID, a.credit_id) ? r.items[0]! : null;
}

/** The names of the header fields that differ. */
export function headerMismatches(h: Row, a: Row, status: number): string[] {
  return Object.entries(header(h, a, -1, status)).filter(([, ok]) => !ok).map(([name]) => "credit." + name);
}

/** The names of the line fields that differ from the opposite of the invoice. */
export async function lineMismatches(ctx: any, a: Row, lines: CreditLine[]): Promise<string[]> {
  const read = await readLines(ctx, a.credit_id);
  if (!read.complete || read.items.length !== lines.length) return ["credit.lines.count"];
  return lines.flatMap(({ body, net, vat }, i) => {
    const l = read.items[i]!;
    const { VATAmountFC: _, ...fields } = body;
    const ok: Row = {
      LineNumber: l.LineNumber === i + 1,
      Item: SAME.Item!(l.Item, body.Item),
      ...Object.fromEntries(Object.entries(fields).filter(([k]) => k !== "Item").map(([k, v]) => [k, SAME[k]!(l[k], v)])),
      AmountFC: same(l.AmountFC, net),
      VATAmountFC: same(l.VATAmountFC, vat)
    };
    return Object.entries(ok).filter(([, v]) => !v).map(([name]) => `credit.lines[${i + 1}].${name}`);
  });
}
