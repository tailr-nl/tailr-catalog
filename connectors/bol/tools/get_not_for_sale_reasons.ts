import { V11, get, offerIdOf, type Row } from "./lib/bol";
import { shapeReasons } from "./lib/reasons";

/**
 * Waarom een aanbieding niet te koop (offline) is, per land (Offer API v11): per reden de
 * categorie, de code, de uitleg van bol en eventueel de ontbrekende kenmerken.
 */
export default async function getNotForSaleReasons(args: Row, ctx: any) {
  const id = offerIdOf(ctx, args.offer_id);
  const r = shapeReasons(await get(ctx, `/retailer/offers/${id}/not-for-sale-reasons`, undefined, V11));
  const count = (r.countries as Row[]).reduce((n, c) => n + c.reasons.length, 0);
  return { ...r, offer_id: r.offer_id ?? id, reason_count: count };
}
