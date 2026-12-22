import { collect, dayNumber, divisionOf, GUID, type Row } from "./exact";

// The label names the step and the field, with a line number at most. Never put a value in it.
export function check(ctx: any, ok: unknown, label: string) {
  if (!ok) ctx.fail("conflict", "Check the invoice, division, order reference and amounts in Exact before continuing. (check: " + label + ")");
}

/** One check per field, in order. All values are evaluated first, so they may not depend on each other. */
export function checks(ctx: any, step: string, fields: Row) {
  for (const [name, ok] of Object.entries(fields)) check(ctx, ok, step + "." + name);
}

export function guid(v: unknown) {
  return typeof v === "string" && GUID.test(v) && v !== "00000000-0000-0000-0000-000000000000";
}

/** A GUID from Exact in lower case, the form used in input and output. */
export function lower(v: unknown) {
  return typeof v === "string" ? v.toLowerCase() : v;
}

export function sameGuid(x: unknown, y: unknown) {
  return typeof x === "string" && lower(x) === lower(y);
}

/** 8021 sales credit note, 8024 direct credit note (API documentation of Exact). */
export const CREDIT_TYPES = [8021, 8024];

// Exact may pad codes with spaces ("2  "). Compare what a field means; an absent value only equals an absent value.
const text = (x: unknown, y: unknown) => typeof x === "string" && x.trim() === String(y).trim();
const number = (x: unknown, y: unknown) => (typeof x === "number" || typeof x === "string" && x.trim() !== "") && Number(x) === y;
export const SAME: Record<string, (x: unknown, y: unknown) => boolean> = {
  Item: (x, y) => y === undefined ? (x ?? undefined) === undefined : sameGuid(x, y),
  GLAccount: sameGuid, Description: text, Quantity: number, UnitPrice: number, VATCode: text
};

export function validate(ctx: any, a: Row) {
  checks(ctx, "input", {
    division: a.division === divisionOf(ctx),
    reference: typeof a.reference === "string" && /^[1-9]\d{0,9}$/.test(a.reference),
    account_id: guid(a.account_id),
    invoice_date: dayNumber(a.invoice_date) !== null,
    total_cents: Number.isSafeInteger(a.total_cents) && a.total_cents > 0,
    vat_cents: Number.isSafeInteger(a.vat_cents) && a.vat_cents >= 0 && a.vat_cents < a.total_cents
  });
}

export async function lookup(ctx: any, a: Row, step: string) {
  validate(ctx, a);
  const result = await collect(ctx, "salesinvoice/SalesInvoices",
    ["InvoiceID","Division","YourRef","InvoiceNumber","Type","Journal","InvoiceTo","OrderedBy","Currency","Status","AmountFC","VATAmountFC","InvoiceDate"],
    "YourRef eq '" + a.reference + "'", {maxRows: 2, maxPages: 2});
  check(ctx, result.complete, step + ".complete");
  return result.items;
}

/** With `credits` a credit note under the same reference does not count: it is no second invoice. */
export async function verified(ctx: any, a: Row, status: number, step: string, credits = false) {
  const rows = (await lookup(ctx, a, step + ".invoice")).filter(h => !credits || !CREDIT_TYPES.includes(h.Type));
  check(ctx, rows.length === 1, step + ".invoice.count");
  check(ctx, guid(a.invoice_id), "input.invoice_id");
  const h = rows[0]!;
  checks(ctx, step + ".invoice", {
    InvoiceID: sameGuid(h.InvoiceID, a.invoice_id),
    Status: h.Status === status,
    Division: String(h.Division) === a.division,
    YourRef: h.YourRef === a.reference,
    Type: h.Type === 8020,
    Journal: h.Journal === "70",
    InvoiceTo: sameGuid(h.InvoiceTo, a.account_id),
    OrderedBy: sameGuid(h.OrderedBy, a.account_id),
    Currency: h.Currency === "EUR",
    AmountFC: String(h.AmountFC) === String(a.total_cents / 100),
    VATAmountFC: String(h.VATAmountFC) === String(a.vat_cents / 100)
  });
  return h;
}

export function lines(ctx: any, a: Row) {
  check(ctx, Array.isArray(a.lines) && a.lines.length > 0 && a.lines.length <= 50, "input.lines");
  let net = 0;
  const result = a.lines.map((l: Row, i: number) => {
    const label = "input.lines[" + (i + 1) + "]";
    checks(ctx, label, {
      GLAccount: guid(l.GLAccount),
      Item: l.Item === undefined || guid(l.Item),
      VATCode: l.VATCode === "2",
      Quantity: Number.isSafeInteger(l.Quantity) && l.Quantity > 0,
      Description: typeof l.Description === "string" && l.Description.trim() && l.Description.length <= 100,
      UnitPrice: Number.isFinite(l.UnitPrice) && Number(l.UnitPrice.toFixed(4)) === l.UnitPrice
    });
    const units = Math.round(l.UnitPrice * 10000) * l.Quantity;
    check(ctx, Number.isSafeInteger(units), label + ".amount");
    net += Math.sign(units) * Math.floor((Math.abs(units) + 50) / 100);
    return {Item:l.Item, GLAccount:l.GLAccount, Description:l.Description, Quantity:l.Quantity,
      UnitPrice:l.UnitPrice, VATCode:"2"};
  });
  check(ctx, net === a.total_cents - a.vat_cents, "input.lines.net");
  return result;
}

export async function matchLines(ctx: any, a: Row, step: string) {
  const expected = lines(ctx, a);
  const r = await collect(ctx, "salesinvoice/SalesInvoiceLines",
    ["ID","InvoiceID","LineNumber","Item","GLAccount","Description","Quantity","UnitPrice","VATCode"],
    "InvoiceID eq guid'" + a.invoice_id + "'");
  checks(ctx, step + ".lines", {complete: r.complete, count: r.items.length === expected.length});
  for (const [i, line] of expected.entries()) {
    const actual = r.items.filter(l => l.LineNumber === i + 1);
    const label = step + ".lines[" + (i + 1) + "]";
    check(ctx, actual.length === 1, label + ".LineNumber");
    check(ctx, sameGuid(actual[0]!.InvoiceID, a.invoice_id), label + ".InvoiceID");
    for (const [k, v] of Object.entries(line)) check(ctx, SAME[k]!(actual[0]![k], v), label + "." + k);
  }
}
