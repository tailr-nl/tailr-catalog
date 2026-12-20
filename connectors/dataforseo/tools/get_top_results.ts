import { intIn, keywordOf, marketOf, num, runTask, type Row } from "./lib/dataforseo";

/**
 * Een omleiding van Google (https://google.com/goto?url=…), zoals Google die sinds eind augustus 2026
 * in de resultaten zet. Zonder resolve_goto_urls geeft DataForSEO die door met domain "google.com".
 * De zandbak (QuickJS) kent geen URL: het adres lezen we zelf.
 */
function isGoogleGoto(url: unknown): boolean {
  if (typeof url !== "string") return false;
  const m = /^https?:\/\/([^\/?#]+)(\/[^?#]*)?/i.exec(url.trim());
  if (!m) return false;
  const host = m[1].replace(/:\d+$/, "").toLowerCase();
  const path = (m[2] ?? "/").replace(/\/+$/, "");
  return (host === "google.com" || host === "www.google.com") && path === "/goto";
}

/** Eén gewoon resultaat. Een onopgeloste omleiding krijgt domain null; de url blijft het goto-adres. */
function shapeItem(i: any): Row {
  const url = i.url ?? null;
  if (isGoogleGoto(url)) return { position: num(i.rank_group), domain: null, url, title: i.title ?? null, unresolved_redirect: true };
  return { position: num(i.rank_group), domain: i.domain ?? null, url, title: i.title ?? null };
}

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
    // Staat bij DataForSEO vanaf 21 december 2026 standaard aan en kost dan een extra pagina.
    resolve_poisoned_results: false,
    // resolve_goto_urls bewust niet: tot 40 s extra en tot 260 s in totaal, boven de tijdslimiet van 125 s.
    // Een time-out op een betaalde opvraging is erger dan een omleiding die de aanroeper zelf oplost.
  });
  const r = result[0] ?? {};
  const items = (Array.isArray(r.items) ? r.items : [])
    .filter((i: any) => i?.type === "organic")
    .slice(0, depth)
    .map(shapeItem);
  return { ...head, data_source: "Google", keyword, ...market, device, measured_at: r.datetime ?? null, ...(r.spell?.keyword ? { data_is_for: String(r.spell.keyword) } : {}), count: items.length, items };
}
