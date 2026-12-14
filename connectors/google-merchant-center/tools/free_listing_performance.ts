import { accountOf, dateOf, intIn, num, type Row } from "./lib/merchant";

/**
 * Klikken en vertoningen uit de gratis vermeldingen (marketing_method ORGANIC) over een periode,
 * per product, per dag of als totaal.
 *
 * Bouwt een query in de Merchant Center Query Language voor product_performance_view en haalt
 * alle pagina's op via de functie search_reports (ctx.call, zodat dit een leesfunctie blijft en
 * de cache en limieten van search_reports gelden). Google geeft impressions en clicks als tekst
 * (int64); hier zijn het getallen. De CTR wordt opnieuw berekend uit de totalen.
 */

const OFFER = /^[^'"\\\n\r]{1,50}$/;
const PAGE = 1000;

type Group = "product" | "date" | "total";

function dateText(d: Row | undefined): string | null {
  if (!d || !d.year) return null;
  return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
}

function ctr(clicks: number, impressions: number): number | null {
  return impressions > 0 ? Math.round((clicks / impressions) * 10_000) / 10_000 : null;
}

export default async function freeListingPerformance(args: Row, ctx: any) {
  const account = accountOf(ctx, args.account);
  const start = dateOf(ctx, args.start_date, "start_date");
  const end = dateOf(ctx, args.end_date, "end_date");
  if (start > end) ctx.fail("invalid_input", "start_date must not be after end_date");
  const group = String(args.group_by ?? "product") as Group;
  if (!["product", "date", "total"].includes(group)) ctx.fail("invalid_input", "group_by must be product, date or total");

  let offers: string[] = [];
  if (args.offer_ids !== undefined && args.offer_ids !== null) {
    if (!Array.isArray(args.offer_ids)) ctx.fail("invalid_input", "offer_ids must be a list");
    offers = [...new Set((args.offer_ids as unknown[]).map((o) => String(o).trim()))];
    if (offers.length > 100) ctx.fail("invalid_input", "At most 100 offer_ids per call");
    for (const o of offers) if (!OFFER.test(o)) ctx.fail("invalid_input", `offer id ${JSON.stringify(o)} is not valid (1-50 characters, no quotes or backslashes)`);
  }
  const limit = intIn(ctx, args.limit, "limit", 1, 1000, 100);
  const maxRows = intIn(ctx, args.max_rows, "max_rows", 1, 20_000, 10_000);

  const fields = group === "product" ? "offer_id, title, impressions, clicks" : "date, impressions, clicks";
  let where = `date BETWEEN '${start}' AND '${end}' AND marketing_method = 'ORGANIC'`;
  if (offers.length) where += ` AND offer_id IN (${offers.map((o) => `'${o}'`).join(", ")})`;
  const query = `SELECT ${fields} FROM product_performance_view WHERE ${where}`;
  ctx.log(query);

  const rows: Row[] = [];
  let token: string | undefined;
  let pages = 0;
  let complete = false;
  while (rows.length < maxRows) {
    const call: Row = { account, query, pageSize: Math.min(PAGE, maxRows - rows.length) };
    if (token) call.pageToken = token;
    const res = await ctx.call("search_reports", call);
    // ctx.call geeft de data van de functie; wees tolerant voor een omhulsel { data }.
    const data: Row = res && typeof res === "object" && !("results" in res) && res.data && typeof res.data === "object" ? res.data : res ?? {};
    pages++;
    const results: Row[] = Array.isArray(data.results) ? data.results : [];
    for (const r of results) if (r.productPerformanceView) rows.push(r.productPerformanceView);
    token = data.nextPageToken || undefined;
    if (!token) {
      complete = true;
      break;
    }
  }

  // Optellen per product of per dag (Google kan een sleutel over meerdere rijen spreiden).
  const sums = new Map<string, Row>();
  let impressions = 0;
  let clicks = 0;
  for (const r of rows) {
    const imp = num(r.impressions);
    const clk = num(r.clicks);
    impressions += imp;
    clicks += clk;
    if (group === "total") continue;
    const key = group === "product" ? String(r.offerId ?? "") : String(dateText(r.date));
    const row = sums.get(key) ?? (group === "product" ? { offer_id: r.offerId ?? null, title: r.title ?? null, impressions: 0, clicks: 0 } : { date: dateText(r.date), impressions: 0, clicks: 0 });
    row.impressions += imp;
    row.clicks += clk;
    sums.set(key, row);
  }
  let list = [...sums.values()].map((r) => ({ ...r, ctr: ctr(r.clicks, r.impressions) }));
  if (group === "product") list.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  else list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const total = list.length;
  if (group === "product") list = list.slice(0, limit);

  return {
    account,
    start_date: start,
    end_date: end,
    group_by: group,
    totals: { impressions, clicks, ctr: ctr(clicks, impressions) },
    complete,
    ...(complete ? {} : { hint: `Stopped at ${rows.length} rows (max_rows). Use a shorter period or offer_ids.` }),
    ...(group === "total" ? {} : { row_count: total, rows: list, truncated: group === "product" && total > limit }),
  };
}
