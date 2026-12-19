import { domainOf, intIn, marketOf, num, runTask, type Row } from "./lib/dataforseo";

/** Zoekwoorden waarop het ene domein in Google staat en het andere niet. Betaald per opvraging en per resultaat. */
export default async function getCompetitorKeywords(args: Row, ctx: any) {
  const competitor = domainOf(ctx, args.competitor, "competitor");
  const own = domainOf(ctx, args.own_domain, "own_domain");
  if (competitor === own) ctx.fail("invalid_input", "competitor and own_domain must be different");
  const market = marketOf(ctx, args);
  const limit = intIn(ctx, args.limit, "limit", 1, 1000, 50);
  const { head, result } = await runTask(ctx, "/dataforseo_labs/google/domain_intersection/live", {
    target1: competitor,
    target2: own,
    intersections: false,
    item_types: ["organic"],
    ...market,
    limit,
    order_by: ["keyword_data.keyword_info.search_volume,desc"],
  });
  const r = result[0] ?? {};
  const items = (Array.isArray(r.items) ? r.items : []).slice(0, limit).map((i: any) => ({
    keyword: i.keyword_data?.keyword,
    volume: num(i.keyword_data?.keyword_info?.search_volume),
    position: num(i.first_domain_serp_element?.rank_group),
    url: i.first_domain_serp_element?.url ?? null,
    updated_at: i.keyword_data?.keyword_info?.last_updated_time ?? null,
  }));
  return { ...head, data_source: "DataForSEO Labs", competitor, own_domain: own, ...market, total: num(r.total_count), count: items.length, items };
}
