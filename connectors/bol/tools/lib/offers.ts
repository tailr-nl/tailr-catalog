import { num, type Row } from "./bol";

/** Staat van het product: NEW, of SECONDHAND met state, of REFURBISHED met grade. */
function conditionOf(c: Row | undefined): Row | null {
  if (!c) return null;
  const out: Row = { category: c.category ?? null };
  if (c.state) out.state = c.state;
  if (c.grade) out.grade = c.grade;
  if (c.margin !== undefined) out.margin = c.margin;
  if (c.comment) out.comment = c.comment;
  return out;
}

/** Een aanbieding (Offer API v11) compact, met de prijs bij 1 stuk apart. */
export function shapeOffer(o: Row): Row {
  const bundles: Row[] = Array.isArray(o.pricing?.bundlePrices) ? o.pricing.bundlePrices : [];
  const single = bundles.find((b) => Number(b?.quantity) === 1) ?? bundles[0];
  const forSale: Row = {};
  for (const c of Array.isArray(o.countryAvailabilities) ? o.countryAvailabilities : []) {
    if (c?.countryCode) forSale[c.countryCode] = c.forSale ?? null;
  }
  const f: Row = o.fulfilment ?? {};
  const dp: Row | undefined = f.deliveryPromise;
  return {
    offer_id: o.offerId ?? null,
    ean: o.ean ?? null,
    reference: o.reference ?? null,
    unknown_product_title: o.unknownProductTitle ?? null,
    bol_product_id: o.product?.bolProductId ?? null,
    condition: conditionOf(o.condition),
    price: num(single?.unitPrice),
    bundle_prices: bundles.map((b) => ({ quantity: num(b?.quantity), unit_price: num(b?.unitPrice) })),
    stock: o.stock
      ? { amount: num(o.stock.amount), corrected: num(o.stock.correctedStock), managed_by_retailer: o.stock.managedByRetailer ?? null }
      : null,
    fulfilment: {
      method: f.method ?? null,
      schedule: f.schedule ?? null,
      profile_id: f.profileId ?? null,
      delivery_promise: dp
        ? { min_days: num(dp.minimumDaysToCustomer), max_days: num(dp.maximumDaysToCustomer), ultimate_order_time: dp.ultimateOrderTime ?? null }
        : null,
    },
    on_hold_by_retailer: o.onHoldByRetailer ?? false,
    for_sale: forSale,
    economic_operator_id: o.economicOperatorId ?? null,
    last_modified: o.lastModifiedDateTime ?? null,
  };
}
