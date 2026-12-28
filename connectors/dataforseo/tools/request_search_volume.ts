import { historyFrom, marketOf, postTasks, volumeKeywords, type Row } from "./lib/dataforseo";

/** Zet het zoekvolume van hooguit 1000 zoekwoorden als één taak in de wachtrij (Standard-methode). Betaald bij het plaatsen. */
export default async function requestSearchVolume(args: Row, ctx: any) {
  const keywords = volumeKeywords(ctx, args.keywords);
  const market = marketOf(ctx, args);
  const date_from = historyFrom(ctx, args.history_months);
  return postTasks(ctx, "/keywords_data/google_ads/search_volume/task_post", [{ keywords, ...market, date_from }]);
}
