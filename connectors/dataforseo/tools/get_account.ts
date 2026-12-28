import { environment, num, type Row } from "./lib/dataforseo";

/** Saldo en de eigen prijzen van het account (GET /appendix/user_data, gratis). De login gaat niet mee terug. */

function price(node: any): Row | null {
  const tiers = node?.priority_normal;
  if (!Array.isArray(tiers) || !tiers.length) return null;
  const out: Row = { per_request_usd: 0, per_result_usd: 0 };
  for (const p of tiers) {
    const cost = num(p?.cost);
    if (cost === null || (p.cost_type !== "per_request" && p.cost_type !== "per_result")) return null;
    out[`${p.cost_type}_usd`] += cost;
  }
  return out;
}

export default async function getAccount(_args: Row, ctx: any) {
  const body = (await ctx.request({ method: "GET", path: "/appendix/user_data" })).data ?? {};
  const r = body.tasks?.[0]?.result?.[0];
  if (!r) ctx.fail("source_error", "DataForSEO gave no account data");
  const p = r.price ?? {};
  return {
    source: "DataForSEO",
    environment: environment(ctx),
    balance_usd: num(r.money?.balance),
    currency: "USD",
    prices: {
      get_search_volume: price(p.keywords_data?.google_ads?.search_volume?.live),
      get_top_results: price(p.serp?.live?.regular),
      // Standard-methode: price() leest priority_normal; hoge prioriteit staat daar niet in.
      request_top_results: price(p.serp?.task_post),
      request_search_volume: price(p.keywords_data?.google_ads?.search_volume?.task_post),
      get_keyword_suggestions: price(p.dataforseo_labs?.keyword_suggestions?.live),
      get_competitor_keywords: price(p.dataforseo_labs?.domain_intersection?.live),
    },
  };
}
