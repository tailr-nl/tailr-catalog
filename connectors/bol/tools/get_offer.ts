import { V11, boolOf, get, offerIdOf, type Row } from "./lib/bol";
import { shapeOffer } from "./lib/offers";
import { shapeReasons } from "./lib/reasons";

/**
 * Eén aanbieding (Offer API v11) op offerId, compact. Met with_reasons (standaard aan) ook
 * waarom hij niet te koop is, per land, als dat zo is.
 */
export default async function getOffer(args: Row, ctx: any) {
  const id = offerIdOf(ctx, args.offer_id);
  const offer = shapeOffer(await get(ctx, `/retailer/offers/${id}`, undefined, V11));
  const withReasons = boolOf(ctx, args.with_reasons, "with_reasons") ?? true;
  const offline = Object.values(offer.for_sale as Row).some((v) => v === false);
  if (withReasons && offline) {
    offer.not_for_sale = shapeReasons(await get(ctx, `/retailer/offers/${id}/not-for-sale-reasons`, undefined, V11)).countries;
  }
  return offer;
}
