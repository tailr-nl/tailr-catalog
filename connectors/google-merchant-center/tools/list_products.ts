import { accountOf, intIn, pageToken, rethrow, shapeProduct, type Row } from "./lib/merchant";

/**
 * Producten zoals Google ze verwerkt heeft, compact: per product de feedvelden die ertoe doen
 * (titel, link, afbeelding, prijs, beschikbaarheid, merk, GTIN, MPN), het oordeel (approved,
 * pending, disapproved), de status per bestemming en het aantal meldingen. Eén pagina per
 * aanroep; blader met page_token. Voor de meldingen zelf: list_product_issues.
 */
export default async function listProducts(args: Row, ctx: any) {
  const account = accountOf(ctx, args.account);
  const query: Row = { pageSize: intIn(ctx, args.page_size, "page_size", 1, 250, 50) };
  const token = pageToken(ctx, args.page_token);
  if (token) query.pageToken = token;
  let data: Row;
  try {
    data = (await ctx.request({ method: "GET", path: `/products/v1/accounts/${account}/products`, query })).data ?? {};
  } catch (e: any) {
    rethrow(ctx, e);
  }
  const products: Row[] = Array.isArray(data!.products) ? data!.products : [];
  return {
    account,
    count: products.length,
    products: products.map(shapeProduct),
    next_page_token: data!.nextPageToken ?? null,
  };
}
