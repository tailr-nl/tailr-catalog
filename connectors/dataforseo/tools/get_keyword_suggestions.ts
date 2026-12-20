import { intIn, keywordOf, marketOf, months, num, runTask, type Row } from "./lib/dataforseo";

/** Zoekwoorden waar het opgegeven woord in voorkomt, met zoekvolume. Betaald per opvraging en per resultaat. */
export default async function getKeywordSuggestions(args: Row, ctx: any) {
  const keyword = keywordOf(ctx, args.keyword);
  const market = marketOf(ctx, args);
  const limit = intIn(ctx, args.limit, "limit", 1, 1000, 50);
  const { head, result } = await runTask(ctx, "/dataforseo_labs/google/keyword_suggestions/live", {
    keyword,
    ...market,
    limit,
    order_by: ["keyword_info.search_volume,desc"],
  });
  const r = result[0] ?? {};
  const items = (Array.isArray(r.items) ? r.items : []).slice(0, limit).map((i: any) => ({
    keyword: i.keyword,
    volume: num(i.keyword_info?.search_volume),
    months: months(i.keyword_info?.monthly_searches),
    difficulty: num(i.keyword_properties?.keyword_difficulty),
    updated_at: i.keyword_info?.last_updated_time ?? null,
  }));
  return { ...head, data_source: "DataForSEO Labs", keyword, ...market, total: num(r.total_count), count: items.length, items };
}
