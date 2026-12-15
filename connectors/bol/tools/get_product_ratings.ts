import { V10, eanOf, num, rethrow, type Row } from "./lib/bol";

/**
 * De beoordelingen van een product (EAN) bij bol (GET /retailer/products/{ean}/ratings): per aantal
 * sterren (1 tot en met 5) het aantal klanten, met het totaal en het gemiddelde op één decimaal. bol
 * geeft via de Retailer API geen reviewteksten en geen namen. Heeft bol (nog) geen beoordelingen voor
 * de EAN, dan antwoordt bol met 404: dat is hier een leeg resultaat (found false, count 0, average
 * null), geen fout van de koppeling.
 */
export default async function getProductRatings(args: Row, ctx: any) {
  const ean = eanOf(ctx, args.ean);
  const stars: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  let d: Row;
  try {
    const res = await ctx.request({ method: "GET", path: `/retailer/products/${ean}/ratings`, headers: { accept: V10 } });
    d = (res?.data ?? {}) as Row;
  } catch (e: any) {
    if (Number(e?.status) === 404) return { ean, found: false, count: 0, average: null, stars };
    rethrow(ctx, e);
  }
  for (const r of Array.isArray(d.ratings) ? d.ratings : []) {
    const s = num(r?.rating);
    const n = num(r?.count);
    if (s === null || n === null || !Number.isInteger(s) || s < 1 || s > 5 || n < 0) continue;
    stars[String(s)] += n;
  }
  const count = Object.values(stars).reduce((a, b) => a + b, 0);
  const sum = Object.entries(stars).reduce((a, [s, n]) => a + Number(s) * n, 0);
  return { ean, found: true, count, average: count ? Math.round((sum * 10) / count) / 10 : null, stars };
}
