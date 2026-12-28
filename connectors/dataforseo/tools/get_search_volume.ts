import { historyFrom, marketOf, runTask, volumeItems, volumeKeywords, type Row } from "./lib/dataforseo";

/** Zoekvolume per maand uit Google Ads, voor hooguit 1000 zoekwoorden in één betaalde opvraging. */
export default async function getSearchVolume(args: Row, ctx: any) {
  const keywords = volumeKeywords(ctx, args.keywords);
  const market = marketOf(ctx, args);
  const date_from = historyFrom(ctx, args.history_months);
  const { head, result } = await runTask(ctx, "/keywords_data/google_ads/search_volume/live", { keywords, ...market, date_from });
  if (head.status === "failed") return { ...head, ...market, count: 0, items: [] };
  const items = volumeItems(keywords, result);
  return { ...head, data_source: "Google Ads", ...market, count: items.length, items };
}
