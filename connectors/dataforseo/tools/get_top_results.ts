import { intIn, keywordOf, marketOf, num, runTask, type Row } from "./lib/dataforseo";

/** De gewone zoekresultaten van Google voor één zoekwoord in één land, per 10 resultaten betaald. */
export default async function getTopResults(args: Row, ctx: any) {
  const keyword = keywordOf(ctx, args.keyword);
  const market = marketOf(ctx, args);
  const depth = intIn(ctx, args.depth, "depth", 10, 100, 10);
  const device = args.device ?? "desktop";
  if (device !== "desktop" && device !== "mobile") ctx.fail("invalid_input", "device must be desktop or mobile");
  const { head, result } = await runTask(ctx, "/serp/google/organic/live/regular", {
    keyword,
    ...market,
    depth,
    device,
    // Staat bij DataForSEO sinds 21 december 2026 standaard aan en kost dan een extra pagina.
    resolve_poisoned_results: false,
  });
  const r = result[0] ?? {};
  const items = (Array.isArray(r.items) ? r.items : [])
    .filter((i: any) => i?.type === "organic")
    .slice(0, depth)
    .map((i: any) => ({ position: num(i.rank_group), domain: i.domain ?? null, url: i.url ?? null, title: i.title ?? null }));
  return { ...head, data_source: "Google", keyword, ...market, device, measured_at: r.datetime ?? null, ...(r.spell?.keyword ? { data_is_for: String(r.spell.keyword) } : {}), count: items.length, items };
}
