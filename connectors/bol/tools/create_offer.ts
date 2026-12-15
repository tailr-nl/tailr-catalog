import { V11, boolOf, eanOf, send, type Row } from "./lib/bol";
import { conditionOf, countriesOf, economicOperatorOf, fulfilmentOf, priceOf, referenceOf, shapeFulfilment, stockOf } from "./lib/write";

/**
 * Nieuwe aanbieding bij bol (Offer API v11, POST /retailer/offers). bol verwerkt dat in v11
 * meteen en geeft 201 met het offerId. Of de aanbieding daarna te koop is, beslist bol apart:
 * daarvoor get_offer of get_not_for_sale_reasons.
 *
 * Eén prijs (bundlePrices met quantity 1), voorraad die bol corrigeert voor open bestellingen
 * (managedByRetailer false), levering door de winkel zelf (FBR).
 */
export default async function createOffer(args: Row, ctx: any) {
  const ean = eanOf(ctx, args.ean);
  const condition = conditionOf(ctx, args.condition);
  const unitPrice = priceOf(ctx, args.unit_price);
  const amount = stockOf(ctx, args.stock_amount);
  const fulfilment = fulfilmentOf(ctx, args);
  if (!fulfilment) ctx.fail("invalid_input", "Give the delivery time: min_days and max_days (a bol delivery promise) or profile_id (your own delivery profile)");
  const body: Row = {
    ean,
    condition,
    pricing: { bundlePrices: [{ quantity: 1, unitPrice }] },
    stock: { amount, managedByRetailer: false },
    fulfilment,
    economicOperatorId: economicOperatorOf(ctx, args.economic_operator_id),
  };
  if (args.reference !== undefined && args.reference !== null && args.reference !== "") body.reference = referenceOf(ctx, args.reference);
  const onHold = boolOf(ctx, args.on_hold, "on_hold");
  if (onHold !== undefined) body.onHoldByRetailer = onHold;
  if (args.countries !== undefined && args.countries !== null && args.countries !== "") body.countryAvailabilities = countriesOf(ctx, args.countries);

  const res = await send(
    ctx,
    "POST",
    "/retailer/offers",
    body,
    "bol already has an offer of this shop for this EAN and condition in one of these countries (409). Find it with list_offers (ean) and change it with update_offer",
    V11,
  );
  const data = res.data;
  return {
    created: true,
    offer_id: data.offerId ?? null,
    process_status_id: data.processStatusId ?? null,
    ean,
    condition: condition.state ?? condition.category,
    unit_price: unitPrice,
    stock_amount: amount,
    delivery: shapeFulfilment(fulfilment as Row),
    economic_operator_id: body.economicOperatorId,
    reference: body.reference ?? null,
    on_hold: body.onHoldByRetailer ?? false,
    countries: Array.isArray(body.countryAvailabilities) ? body.countryAvailabilities.map((c: Row) => c.countryCode) : null,
    note: "bol checks the offer separately; see get_offer for whether it is for sale.",
  };
}
