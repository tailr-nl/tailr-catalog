import { accountOf, destinationsOf, intIn, issueOf, rethrow, verdictOf, type Row } from "./lib/merchant";

/**
 * Producten met meldingen van Google, met per melding de reden en wat je eraan doet.
 *
 * De Merchant API kan producten niet op status filteren; deze functie bladert daarom zelf door
 * alle producten (pagina's van 1.000) tot max_products en houdt alleen de producten met
 * meldingen van de gevraagde ernst over. complete = false als het plafond eerder kwam dan het
 * einde van de lijst.
 */

const SEVERITIES: Record<string, string[]> = {
  disapproved: ["DISAPPROVED"],
  impacted: ["DISAPPROVED", "DEMOTED"],
  all: ["DISAPPROVED", "DEMOTED", "NOT_IMPACTED", "SEVERITY_UNSPECIFIED"],
};
const RANK: Record<string, number> = { DISAPPROVED: 0, DEMOTED: 1, NOT_IMPACTED: 2 };
const CONTEXT = /^[A-Z_]{3,60}$/;
const PAGE = 1000;

export default async function listProductIssues(args: Row, ctx: any) {
  const account = accountOf(ctx, args.account);
  const severityKey = String(args.severity ?? "impacted");
  if (!SEVERITIES[severityKey]) ctx.fail("invalid_input", "severity must be disapproved, impacted or all");
  const wanted = new Set(SEVERITIES[severityKey]);
  let context: string | undefined;
  if (args.reporting_context !== undefined && args.reporting_context !== null && args.reporting_context !== "") {
    context = String(args.reporting_context).toUpperCase();
    if (!CONTEXT.test(context)) ctx.fail("invalid_input", "reporting_context must be a reporting context such as FREE_LISTINGS or SHOPPING_ADS");
  }
  const maxProducts = intIn(ctx, args.max_products, "max_products", 1, 10_000, 2_000);
  const limit = intIn(ctx, args.limit, "limit", 1, 500, 100);

  const found: Row[] = [];
  let scanned = 0;
  let pages = 0;
  let token: string | undefined;
  let complete = false;
  while (scanned < maxProducts) {
    const query: Row = { pageSize: Math.min(PAGE, maxProducts - scanned) };
    if (token) query.pageToken = token;
    let data: Row;
    try {
      data = (await ctx.request({ method: "GET", path: `/products/v1/accounts/${account}/products`, query })).data ?? {};
    } catch (e: any) {
      rethrow(ctx, e);
    }
    pages++;
    const list: Row[] = Array.isArray(data!.products) ? data!.products : [];
    scanned += list.length;
    for (const p of list) {
      const raw: Row[] = Array.isArray(p.productStatus?.itemLevelIssues) ? p.productStatus.itemLevelIssues : [];
      const issues = raw
        .filter((i) => wanted.has(i.severity ?? "SEVERITY_UNSPECIFIED"))
        .filter((i) => !context || i.reportingContext === context)
        .map(issueOf)
        .sort((a, b) => (RANK[a.severity] ?? 3) - (RANK[b.severity] ?? 3));
      if (!issues.length) continue;
      const a: Row = p.productAttributes ?? {};
      found.push({
        id: p.base64EncodedName ?? p.name ?? null,
        offer_id: p.offerId ?? null,
        title: a.title ?? null,
        link: a.link ?? null,
        status: verdictOf(p.productStatus),
        destinations: destinationsOf(p.productStatus),
        issues,
      });
    }
    token = data!.nextPageToken || undefined;
    if (!token) {
      complete = true;
      break;
    }
  }
  ctx.log(`${pages} pages, ${scanned} products, ${found.length} with issues`);

  // Afgekeurd eerst, dan het aantal meldingen.
  found.sort((x, y) => (RANK[x.issues[0].severity] ?? 3) - (RANK[y.issues[0].severity] ?? 3) || y.issues.length - x.issues.length);
  const byCode = new Map<string, Row>();
  for (const p of found) {
    const seen = new Set<string>();
    for (const i of p.issues) {
      const key = `${i.code}|${i.severity}`;
      if (seen.has(key)) continue; // dezelfde melding voor een andere bestemming telt één keer per product
      seen.add(key);
      const row = byCode.get(key) ?? { code: i.code, severity: i.severity, description: i.description, products: 0 };
      row.products++;
      byCode.set(key, row);
    }
  }
  return {
    account,
    severity: severityKey,
    reporting_context: context ?? null,
    scanned,
    complete,
    ...(complete ? {} : { hint: `Stopped after ${scanned} products (max_products). Raise max_products (up to 10000) to scan more.` }),
    products_with_issues: found.length,
    by_issue: [...byCode.values()].sort((a, b) => b.products - a.products),
    products: found.slice(0, limit),
    truncated: found.length > limit,
  };
}
