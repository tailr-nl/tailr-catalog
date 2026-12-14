import { fail, shape, target } from "./lib/seo";
import type { Row } from "./lib/orders";

/**
 * Titel en omschrijving voor Google van één pagina, bericht, product of categorie: de eigen waarde
 * van de shop, waar die vandaan komt (eigen, rank_math of sjabloon) en wat de site nu toont, plus de FAQ.
 */
export default async function getSeo(args: Row, ctx: any) {
  const query = target(ctx, args);
  try {
    return shape((await ctx.request({ method: "GET", path: "/kph/seo", query })).data ?? {});
  } catch (e: any) {
    fail(ctx, e, query);
  }
}
