import { deviceOf, intIn, keywordOf, marketOf, postTasks, type Row } from "./lib/dataforseo";

/** Zet voor 1 tot 100 zoekwoorden een taak in de wachtrij (Standard-methode), in één verzoek. Betaald bij het plaatsen. */
export default async function requestTopResults(args: Row, ctx: any) {
  if (!Array.isArray(args.keywords) || !args.keywords.length || args.keywords.length > 100) ctx.fail("invalid_input", "keywords must be a list of 1 to 100 keywords");
  // Niet ontdubbelen: de aanroeper krijgt per ingevoerd zoekwoord een item, in dezelfde volgorde.
  const keywords = (args.keywords as unknown[]).map((k) => keywordOf(ctx, k, "keywords"));
  const market = marketOf(ctx, args);
  const depth = intIn(ctx, args.depth, "depth", 10, 100, 10);
  const device = deviceOf(ctx, args.device);
  const priority = args.priority ?? "normal";
  if (priority !== "normal" && priority !== "high") ctx.fail("invalid_input", "priority must be normal or high");
  const posted = await postTasks(ctx, "/serp/google/organic/task_post", keywords.map((keyword) => ({
    keyword,
    ...market,
    depth,
    device,
    // Bij DataForSEO is 1 normaal en 2 hoog.
    priority: priority === "high" ? 2 : 1,
    // Controle op vervuilde resultaten: altijd aan, kost één extra pagina per zoekwoord.
    resolve_poisoned_results: true,
    // Bij normal is er geen haast: omleidingen van Google laten oplossen. Bij high niet, dat maakt de taak trager.
    ...(priority === "normal" ? { resolve_goto_urls: true } : {}),
  })));
  // checked: de taken zijn met controle geplaatst. collect_top_results zegt dat niet; de aanroeper bewaart het.
  return { ...posted, checked: true };
}
