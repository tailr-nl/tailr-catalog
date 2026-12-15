import { V11, boolOf, get, num, offerIdOf, send, type Row } from "./lib/bol";
import { countriesOf, economicOperatorOf, fulfilmentOf, priceOf, referenceOf, shapeFulfilment, stockOf } from "./lib/write";

const given = (v: unknown) => v !== undefined && v !== null && v !== "";

/**
 * Een aanbieding wijzigen (Offer API v11, PATCH /retailer/offers/{offer-id}). Alleen de
 * gegeven velden gaan mee; de rest blijft zoals hij is. EAN en staat kan bol niet wijzigen.
 *
 * Prijs: bol vervangt de hele lijst bundlePrices. Daarom haalt de functie eerst de aanbieding
 * op en houdt ze de staffels (vanaf 2 stuks) zoals ze zijn; die moeten onder de nieuwe prijs
 * per stuk blijven. Levertijd: alleen voor FBR (bij FBB bepaalt bol de levering).
 * 409 (gelijktijdige wijziging): conflict.
 */
export default async function updateOffer(args: Row, ctx: any) {
  const id = offerIdOf(ctx, args.offer_id);
  if (given(args.ean) || given(args.condition)) {
    ctx.fail("invalid_input", "bol cannot change the EAN or condition of an offer. Create a new offer with create_offer instead");
  }
  const body: Row = {};
  const changed: string[] = [];

  const price = given(args.unit_price) ? priceOf(ctx, args.unit_price) : undefined;
  const fulfilment = fulfilmentOf(ctx, args);
  if (given(args.stock_amount)) {
    body.stock = { amount: stockOf(ctx, args.stock_amount) };
    changed.push("stock_amount");
  }
  if (given(args.economic_operator_id)) {
    body.economicOperatorId = economicOperatorOf(ctx, args.economic_operator_id);
    changed.push("economic_operator_id");
  }
  if (given(args.reference)) {
    body.reference = referenceOf(ctx, args.reference);
    changed.push("reference");
  }
  const onHold = boolOf(ctx, args.on_hold, "on_hold");
  if (onHold !== undefined) {
    body.onHoldByRetailer = onHold;
    changed.push("on_hold");
  }
  if (given(args.countries)) {
    body.countryAvailabilities = countriesOf(ctx, args.countries);
    changed.push("countries");
  }
  if (price === undefined && !fulfilment && !changed.length) {
    ctx.fail("invalid_input", "Nothing to change: give at least one of unit_price, stock_amount, min_days and max_days or profile_id, economic_operator_id, reference, on_hold, countries");
  }

  // Prijs en levertijd hangen af van wat er nu staat: eerst de aanbieding lezen.
  if (price !== undefined || fulfilment) {
    const current = await get(ctx, `/retailer/offers/${id}`, undefined, V11);
    if (price !== undefined) {
      const bundles: Row[] = Array.isArray(current.pricing?.bundlePrices) ? current.pricing.bundlePrices : [];
      const rest = bundles.filter((b) => Number(b?.quantity) > 1).sort((a, b) => Number(a.quantity) - Number(b.quantity));
      const tooHigh = rest.find((b) => !(Number(num(b.unitPrice)) < price));
      if (tooHigh) {
        ctx.fail(
          "invalid_input",
          `The bundle price for ${tooHigh.quantity} pieces (${tooHigh.unitPrice}) must stay below the price per piece (${price}). Change the bundle prices in the bol seller dashboard first, or choose a higher unit_price`,
        );
      }
      body.pricing = { bundlePrices: [{ quantity: 1, unitPrice: price }, ...rest.map((b) => ({ quantity: Number(b.quantity), unitPrice: num(b.unitPrice) }))] };
      changed.push("unit_price");
    }
    if (fulfilment) {
      const method = current.fulfilment?.method;
      if (method && method !== "FBR") {
        ctx.fail("invalid_input", `This offer is fulfilled by bol (${method}); bol sets its delivery time. The delivery time can only be changed for offers the shop ships itself (FBR)`);
      }
      body.fulfilment = fulfilment;
      changed.push("delivery");
    }
  }

  await send(
    ctx,
    "PATCH",
    `/retailer/offers/${id}`,
    body,
    "bol is processing another change to this offer at the same time (409 conflict). Nothing was changed by this call. Read the offer again with get_offer and retry once",
    V11,
  );
  const out: Row = { updated: true, offer_id: id, changed };
  if (price !== undefined) out.unit_price = price;
  if (body.pricing && body.pricing.bundlePrices.length > 1) out.bundle_prices = body.pricing.bundlePrices.map((b: Row) => ({ quantity: b.quantity, unit_price: b.unitPrice }));
  if (body.stock) out.stock_amount = body.stock.amount;
  if (fulfilment) out.delivery = shapeFulfilment(fulfilment);
  if (body.economicOperatorId) out.economic_operator_id = body.economicOperatorId;
  if (body.reference) out.reference = body.reference;
  if (onHold !== undefined) out.on_hold = onHold;
  if (body.countryAvailabilities) out.countries = body.countryAvailabilities.map((c: Row) => c.countryCode);
  return out;
}
