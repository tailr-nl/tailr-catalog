import { collect, dayNumber, divisionOf, GUID, type Row } from "./exact";

export function check(ctx: any, ok: unknown) {
  if (!ok) ctx.fail("conflict", "Check the invoice, division, order reference and amounts in Exact before continuing.");
}

export function guid(v: unknown) {
  return typeof v === "string" && GUID.test(v) && v !== "00000000-0000-0000-0000-000000000000";
}

export function validate(ctx: any, a: Row) {
  check(ctx, a.division === divisionOf(ctx) && typeof a.reference === "string" && /^[1-9]\d{0,9}$/.test(a.reference)
    && guid(a.account_id) && dayNumber(a.invoice_date) !== null
    && Number.isSafeInteger(a.total_cents) && a.total_cents > 0
    && Number.isSafeInteger(a.vat_cents) && a.vat_cents >= 0 && a.vat_cents < a.total_cents);
}

export async function lookup(ctx: any, a: Row) {
  validate(ctx, a);
  const result = await collect(ctx, "salesinvoice/SalesInvoices",
    ["InvoiceID","Division","YourRef","InvoiceNumber","Type","Journal","InvoiceTo","OrderedBy","Currency","Status","AmountFC","VATAmountFC","InvoiceDate"],
    "YourRef eq '" + a.reference + "'", {maxRows: 2, maxPages: 2});
  check(ctx, result.complete);
  return result.items;
}

export async function verified(ctx: any, a: Row, status: number) {
  const rows = await lookup(ctx, a);
  const h = rows[0]!;
  check(ctx, rows.length === 1 && guid(a.invoice_id) && h.InvoiceID === a.invoice_id && h.Status === status
    && String(h.Division) === a.division && h.YourRef === a.reference && h.Type === 8020
    && h.Journal === "70" && h.InvoiceTo === a.account_id && h.OrderedBy === a.account_id
    && h.Currency === "EUR" && String(h.AmountFC) === String(a.total_cents / 100) && String(h.VATAmountFC) === String(a.vat_cents / 100));
  return h;
}

export function lines(ctx: any, a: Row) {
  check(ctx, Array.isArray(a.lines) && a.lines.length > 0 && a.lines.length <= 50);
  let net = 0;
  const result = a.lines.map((l: Row) => {
    check(ctx, guid(l.GLAccount) && (l.Item === undefined || guid(l.Item)) && l.VATCode === "2"
      && Number.isSafeInteger(l.Quantity) && l.Quantity > 0 && typeof l.Description === "string"
      && l.Description.trim() && l.Description.length <= 100 && Number.isFinite(l.UnitPrice)
      && Number(l.UnitPrice.toFixed(4)) === l.UnitPrice);
    const units = Math.round(l.UnitPrice * 10000) * l.Quantity;
    check(ctx, Number.isSafeInteger(units));
    net += Math.sign(units) * Math.floor((Math.abs(units) + 50) / 100);
    return {Item:l.Item, GLAccount:l.GLAccount, Description:l.Description, Quantity:l.Quantity,
      UnitPrice:l.UnitPrice, VATCode:"2"};
  });
  check(ctx, net === a.total_cents - a.vat_cents);
  return result;
}

export async function matchLines(ctx: any, a: Row) {
  const expected = lines(ctx, a);
  const r = await collect(ctx, "salesinvoice/SalesInvoiceLines",
    ["ID","InvoiceID","LineNumber","Item","GLAccount","Description","Quantity","UnitPrice","VATCode"],
    "InvoiceID eq guid'" + a.invoice_id + "'");
  check(ctx, r.complete && r.items.length === expected.length);
  for (const [i, line] of expected.entries()) {
    const actual = r.items.filter(l => l.LineNumber === i + 1);
    check(ctx, actual.length === 1 && actual[0]!.InvoiceID === a.invoice_id
      && Object.entries(line).every(([k,v]) => (actual[0]![k] ?? undefined) === v));
  }
}
