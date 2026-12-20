import { intIn, keywordOf, marketOf, months, normal, num, runTask, type Row } from "./lib/dataforseo";

/** Zoekvolume per maand uit Google Ads, voor hooguit 1000 zoekwoorden in één betaalde opvraging. */
export default async function getSearchVolume(args: Row, ctx: any) {
  if (!Array.isArray(args.keywords) || !args.keywords.length || args.keywords.length > 1000) ctx.fail("invalid_input", "keywords must be a list of 1 to 1000 keywords");
  const keywords = [...new Set((args.keywords as unknown[]).map((k) => keywordOf(ctx, k, "keywords")))];
  const market = marketOf(ctx, args);
  const back = intIn(ctx, args.history_months, "history_months", 1, 47, 12);
  const now = new Date(ctx.now);
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 10);
  const { head, result } = await runTask(ctx, "/keywords_data/google_ads/search_volume/live", { keywords, ...market, date_from: from });
  if (head.status === "failed") return { ...head, ...market, count: 0, items: [] };
  const found = new Map(result.map((r) => [normal(r.keyword), r]));
  const items = keywords.map((keyword) => {
    const r = found.get(keyword);
    const bid = { low: num(r?.low_top_of_page_bid), high: num(r?.high_top_of_page_bid) };
    return {
      keyword,
      // null = de bron geeft geen cijfer; dat is iets anders dan 0 zoekopdrachten.
      volume: num(r?.search_volume),
      months: months(r?.monthly_searches),
      competition: r?.competition ?? null,
      competition_index: num(r?.competition_index),
      cpc_usd: num(r?.cpc),
      bid_usd: bid.low === null && bid.high === null ? null : bid,
      ...(r?.spell ? { data_is_for: String(r.spell) } : {}),
    };
  });
  return { ...head, data_source: "Google Ads", ...market, count: items.length, items };
}
