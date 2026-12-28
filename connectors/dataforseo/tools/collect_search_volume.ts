import { getTask, normal, num, volumeItems, type Row } from "./lib/dataforseo";

/** Haalt het zoekvolume van een geplaatste taak op. Gratis, tot 30 dagen na het plaatsen. */
export default async function collectSearchVolume(args: Row, ctx: any) {
  const { head, data, result } = await getTask(ctx, "/keywords_data/google_ads/search_volume/task_get", args.task_id);
  const market = { location_code: num(data.location_code ?? result[0]?.location_code), language_code: data.language_code ?? result[0]?.language_code ?? null };
  if (head.status === "failed" || head.status === "pending") return { ...head, ...market, count: 0, items: [] };
  // De gevraagde woorden staan in de taak, zodat ook een woord zonder antwoord een item krijgt.
  const keywords: string[] = (Array.isArray(data.keywords) ? data.keywords : result.map((r) => r.keyword)).map(normal);
  const items = volumeItems(keywords, result);
  return { ...head, data_source: "Google Ads", ...market, count: items.length, items };
}
