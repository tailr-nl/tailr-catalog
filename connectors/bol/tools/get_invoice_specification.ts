import { cents, get, intIn, invoiceIdOf, num, oneOf, ubl, type Row } from "./lib/bol";

/** Namen van eigenschappen die bol gebruikt, Engels of Nederlands, naar één veld. */
const KNOWN: Record<string, string> = {
  orderid: "order_id",
  bestelnummer: "order_id",
  ean: "ean",
  trackandtrace: "track_and_trace",
  "track and trace": "track_and_trace",
};

function transactionOf(t: Row): Row {
  const props: Row = {};
  const out: Row = {
    id: t.id ?? null,
    invoice_line: t.invoiceLineRef ?? null,
    type: ubl(t.item?.Name),
    description: ubl(t.item?.Description),
    order_id: null,
    ean: null,
    quantity: num(ubl(t.invoicedQuantity)),
    amount_excl_vat: num(ubl(t.lineExtensionAmount)),
    vat_amount: num(ubl(t.taxTotal?.TaxAmount ?? (Array.isArray(t.taxTotal) ? t.taxTotal[0]?.TaxAmount : undefined))),
    vat_percent: num(ubl(Array.isArray(t.item?.ClassifiedTaxCategory) ? t.item.ClassifiedTaxCategory[0]?.Percent : undefined)),
  };
  for (const p of Array.isArray(t.item?.AdditionalItemProperty) ? t.item.AdditionalItemProperty : []) {
    const name = String(ubl(p?.Name) ?? "").trim();
    const value = ubl(p?.Value);
    if (!name) continue;
    const key = KNOWN[name.toLowerCase()];
    if (key) out[key] = value ?? null;
    else props[name] = value ?? null;
  }
  if (Object.keys(props).length) out.properties = props;
  return out;
}

/**
 * De specificatie van een factuur: alle transacties (verkoop, commissie, verzendlabels en meer),
 * met per transactie het bestelnummer en de EAN als bol die geeft. Met een samenvatting per soort
 * en, op verzoek, per bestelling of EAN. Eén pagina (hooguit 25.000 regels van bol) per aanroep.
 */
export default async function getInvoiceSpecification(args: Row, ctx: any) {
  const id = invoiceIdOf(ctx, args.invoice_id);
  const page = intIn(ctx, args.page, "page", 1, 1000, 1);
  const groupBy = oneOf(ctx, args.group_by, "group_by", ["TYPE", "ORDER", "EAN"], "TYPE");
  const limit = intIn(ctx, args.limit, "limit", 0, 2000, 200);
  const filterType = args.type ? String(args.type).trim().toUpperCase() : undefined;
  const filterOrder = args.order_id ? String(args.order_id).trim() : undefined;

  const d = await get(ctx, `/retailer/invoices/${id}/specification`, { page });
  const all: Row[] = (Array.isArray(d.invoiceSpecification) ? d.invoiceSpecification : []).map(transactionOf);
  const picked = all.filter((t) => (!filterType || String(t.type).toUpperCase() === filterType) && (!filterOrder || String(t.order_id) === filterOrder));

  const groups = new Map<string, Row>();
  for (const t of picked) {
    const key = String((groupBy === "ORDER" ? t.order_id : groupBy === "EAN" ? t.ean : t.type) ?? "(none)");
    const g = groups.get(key) ?? { key, count: 0, amount_excl_vat: 0, vat_amount: 0 };
    g.count += 1;
    g.amount_excl_vat += t.amount_excl_vat ?? 0;
    g.vat_amount += t.vat_amount ?? 0;
    groups.set(key, g);
  }
  const summary = [...groups.values()]
    .map((g) => ({ [groupBy.toLowerCase()]: g.key, count: g.count, amount_excl_vat: cents(g.amount_excl_vat), vat_amount: cents(g.vat_amount) }))
    .sort((a, b) => Math.abs(b.amount_excl_vat) - Math.abs(a.amount_excl_vat));
  const total = picked.reduce((s, t) => s + (t.amount_excl_vat ?? 0), 0);
  const vat = picked.reduce((s, t) => s + (t.vat_amount ?? 0), 0);

  return {
    invoice_id: id,
    page,
    transactions_on_page: all.length,
    matching: picked.length,
    totals: { amount_excl_vat: cents(total), vat_amount: cents(vat) },
    group_by: groupBy.toLowerCase(),
    group_count: summary.length,
    summary: summary.slice(0, 500),
    transactions: picked.slice(0, limit),
    truncated: picked.length > limit,
  };
}
