import { deviceOf, intIn, keywordOf, marketOf, runTask, serpAnswer, type Row } from "./lib/dataforseo";

/** De gewone zoekresultaten van Google voor één zoekwoord in één land, per 10 resultaten betaald, plus één pagina voor de controle. */
export default async function getTopResults(args: Row, ctx: any) {
  const keyword = keywordOf(ctx, args.keyword);
  const market = marketOf(ctx, args);
  const depth = intIn(ctx, args.depth, "depth", 10, 100, 10);
  const device = deviceOf(ctx, args.device);
  const { head, result } = await runTask(ctx, "/serp/google/organic/live/regular", {
    keyword,
    ...market,
    depth,
    device,
    // Controle op vervuilde resultaten: altijd aan, kost één extra pagina per opvraging.
    resolve_poisoned_results: true,
    // resolve_goto_urls bewust niet: tot 40 s extra en tot 260 s in totaal, boven de tijdslimiet van 125 s.
    // Een time-out op een betaalde opvraging is erger dan een omleiding die de aanroeper zelf oplost.
  });
  return { ...head, checked: true, ...serpAnswer({ keyword, ...market, device }, depth, result) };
}
