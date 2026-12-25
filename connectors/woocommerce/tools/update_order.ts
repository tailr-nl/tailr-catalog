import { ADDRESS_KEYS, EDITABLE, LINE_IDS, addressFrom, couponCode, missingOrderData, orderFromLines, parseAddress, parseLines, parseShipping, percent, planLine, posInt, requireLineData, settings, summarize, type LineChange, type Row } from "./lib/orders";

/**
 * Heeft de bestelling een verzendadres? Uit het antwoord van WooCommerce op onze eigen wijziging, dus met alle velden.
 * "nee" alleen als elk veld er is en leeg is; is er een veld weg of staat er alleen een naam of land, dan "onbekend".
 * Het adres zelf komt niet in het antwoord aan de gebruiker.
 */
function shippingAddress(order: Row): "ja" | "nee" | "onbekend" {
  const s: unknown = order.shipping;
  if (!s || typeof s !== "object" || Array.isArray(s)) return "onbekend";
  const filled = (key: string): boolean => typeof (s as Row)[key] === "string" && (s as Row)[key].trim() !== "";
  if (["address_1", "address_2", "postcode", "city"].some(filled)) return "ja";
  return ADDRESS_KEYS.every((key) => typeof (s as Row)[key] === "string" && !filled(key)) && !filled("phone") ? "nee" : "onbekend";
}

/**
 * Een concept-bestelling aanpassen: prijs, aantal en korting per regel, een kortingscode, de
 * verzendmethode, en de klantgegevens (factuur- en verzendadres) en de opmerking van de klant. Alleen bij status pending of on-hold, net als in WooCommerce zelf, of een
 * conceptstatus van de shop (instelling DRAFT_STATUSES): daarna is er betaald en hoort het bedrag
 * niet meer te veranderen.
 *
 * Eén keer get_order_lines (de bestelling zoals hij nu is, zonder klantgegevens) en één PUT met alleen wat verandert. Staat er na een
 * wijziging van billing zeker nog geen verzendadres, dan volgt een tweede PUT met het factuuradres als verzendadres. Klantgegevens
 * gaan naar WooCommerce en komen niet terug in het antwoord: alleen welke velden zijn gezet.
 */
export default async function updateOrder(args: Row, ctx: any) {
  const cfg = settings(ctx);
  const editable = [...EDITABLE, ...cfg.drafts];
  const orderId = posInt(ctx, args.order_id, "order_id");
  const lines = parseLines(ctx, args.lines, "update");
  const orderDiscount = args.discount_percent === undefined || args.discount_percent === null ? undefined : percent(ctx, args.discount_percent, "discount_percent");
  const couponArg = couponCode(ctx, args.coupon_code);
  const shippingMethod = parseShipping(ctx, args.shipping_method);
  const billingInput = parseAddress(ctx, args.billing, "billing");
  const shippingInput = parseAddress(ctx, args.shipping, "shipping");
  const hasBilling = !!billingInput && Object.keys(billingInput).length > 0;
  const hasShipping = !!shippingInput && Object.keys(shippingInput).length > 0;
  // customer_note "" haalt de opmerking weg; niet meegegeven = laten staan
  let note: string | undefined;
  if (args.customer_note !== undefined && args.customer_note !== null) {
    if (typeof args.customer_note !== "string" || args.customer_note.length > 1000) ctx.fail("invalid_input", "customer_note must be text of at most 1000 characters");
    note = args.customer_note.trim();
  }
  if (!lines.length && orderDiscount === undefined && couponArg === undefined && !shippingMethod && !hasBilling && !hasShipping && note === undefined) ctx.fail("invalid_input", "Nothing to change: give lines, discount_percent, coupon_code, shipping_method, billing, shipping or customer_note");

  let order: Row;
  try {
    order = orderFromLines((await ctx.call("get_order_lines", { id: orderId })) ?? {});
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", `No order with id ${orderId}`);
    throw e;
  }
  if (!editable.includes(order.status)) ctx.fail("invalid_input", `Order ${orderId} has status "${String(order.status).slice(0, 40)}" and can no longer be changed. Only orders with status ${editable.join(", ")} can.`);

  // Ontbreekt een gegeven waarmee de regels worden berekend, dan stopt de functie hier en schrijft zij niets
  const lineItemsTouched = lines.length > 0 || orderDiscount !== undefined || couponArg !== undefined;
  const needed = [...LINE_IDS, "line_quantity", "line_subtotal", "line_total"];
  if (lines.some((l) => l.price)) {
    if (typeof order.prices_include_tax !== "boolean") missingOrderData(ctx, "prices_include_tax");
    if (order.prices_include_tax) needed.push("line_subtotal_tax", "line_tax_ids", "line_tax_subtotals", "line_tax_totals");
  }
  if (lineItemsTouched) {
    requireLineData(ctx, order, needed);
    if (!Array.isArray(order.coupon_codes)) missingOrderData(ctx, "coupon_codes");
  }
  if (shippingMethod && !(Array.isArray(order.shipping_line_id) && order.shipping_line_id.every((id: unknown) => typeof id === "number"))) missingOrderData(ctx, "shipping_line_id");

  const existing: Row[] = Array.isArray(order.line_items) ? order.line_items : [];
  const currentCoupons: string[] = (Array.isArray(order.coupon_lines) ? order.coupon_lines : []).map((c: Row) => c?.code).filter((c: unknown): c is string => typeof c === "string" && c !== "");
  // coupon_code "" haalt de kortingscodes weg; niet meegegeven = laten staan
  const coupons = couponArg === undefined ? currentCoupons : couponArg === "" ? [] : [couponArg];
  const anyDiscount = orderDiscount !== undefined || lines.some((l) => l.discount);
  if (coupons.length && anyDiscount) ctx.fail("invalid_input", `Use either a coupon or discount_percent, not both: WooCommerce recalculates the lines when a coupon applies. ${couponArg ? "" : `This order has coupon ${currentCoupons.join(", ")}; remove it with coupon_code "" first.`}`.trim());

  const warnings: string[] = [];
  const wanted = new Map<number, (typeof lines)[number]>();
  lines.forEach((want, i) => {
    const matches = want.line_id !== undefined ? existing.filter((l) => l.id === want.line_id) : existing.filter((l) => l.product_id === want.product_id && (want.variation_id === undefined || Number(l.variation_id) === want.variation_id));
    if (!matches.length) ctx.fail("not_found", `lines[${i}]: this order has no line for that ${want.line_id !== undefined ? "line_id" : "product"}. Adding or removing products is not possible here.`);
    if (matches.length > 1) ctx.fail("invalid_input", `lines[${i}]: the product is on more than one line of this order; use line_id (regel_id)`);
    const id = Number(matches[0]!.id);
    if (wanted.has(id)) ctx.fail("invalid_input", `lines[${i}]: the same order line is listed twice`);
    wanted.set(id, want);
  });

  const changes: LineChange[] = [];
  if (lineItemsTouched) {
    for (const [at, line] of existing.entries()) {
      const want = wanted.get(Number(line.id));
      if (want || orderDiscount !== undefined || coupons.length || couponArg === "") requireLineData(ctx, order, needed, at);
      const change = planLine(
        order,
        line,
        {
          price: want?.price,
          quantity: want?.quantity,
          discount: want?.discount ?? orderDiscount,
          // Met een kortingscode rekent WooCommerce de korting zelf; zonder code vervalt de korting van een verwijderde code
          resetDiscount: coupons.length > 0 || couponArg === "",
        },
        warnings,
      );
      if (change) changes.push(change);
    }
  }

  const body: Row = {};
  if (changes.length) body.line_items = changes;
  // Kortingscodes opnieuw meesturen als de regels veranderen: dan rekent WooCommerce ze opnieuw door
  if (couponArg !== undefined || (changes.length && currentCoupons.length)) body.coupon_lines = coupons.map((code) => ({ code }));
  if (shippingMethod) {
    const current: Row[] = Array.isArray(order.shipping_lines) ? order.shipping_lines : [];
    body.shipping_lines = [current.length ? { id: current[0]!.id, ...shippingMethod } : shippingMethod];
    if (current.length > 1) warnings.push("The order has more than one shipping line; only the first was changed.");
  }
  if (hasBilling) body.billing = billingInput;
  if (hasShipping) body.shipping = shippingInput;
  if (note !== undefined) body.customer_note = note;
  // Nog geen verzendadres op de bestelling: het factuuradres is ook het verzendadres, net als bij create_order
  const copy = hasBilling && !hasShipping ? addressFrom(billingInput, false) : {};
  if ((body.billing?.country && body.billing.country !== String(order.billing_country ?? "").toUpperCase()) || (body.shipping?.country && body.shipping.country !== String(order.shipping_country ?? "").toUpperCase()))
    warnings.push("The country changed. WooCommerce does not recalculate tax and shipping for a new country by itself; check the total.");
  if (!Object.keys(body).length) {
    // Uit get_order_lines: zonder betaallink en klant_id, dus die ook niet als leeg tonen
    const { betaallink: _link, klant_id: _customer, ...unchanged } = summarize(order, warnings, cfg);
    return { ...unchanged, gewijzigd: false };
  }

  let updated: Row = (await ctx.request({ method: "PUT", path: `/orders/${orderId}`, body })).data ?? {};
  let shippingSet: Row = body.shipping ?? {};
  if (Object.keys(copy).length) {
    const present = shippingAddress(updated);
    if (present === "nee") {
      // Mislukt dit verzoek, dan meldt Tailr Core zelf dat de eerste wijziging al is gedaan (completed_writes)
      updated = (await ctx.request({ method: "PUT", path: `/orders/${orderId}`, body: { shipping: copy } })).data ?? {};
      shippingSet = copy;
    } else if (present === "onbekend") {
      warnings.push("The billing address was not copied to the shipping address, because it is not certain that the order has no shipping address. If the shipping address must change too, call update_order again with shipping.");
    }
  }
  const customerFields = [...Object.keys(body.billing ?? {}).map((k) => `billing.${k}`), ...Object.keys(shippingSet).map((k) => `shipping.${k}`)];
  return { ...summarize(updated, warnings, cfg), gewijzigd: true, totaal_was: typeof order.total === "string" ? order.total.slice(0, 30) : null, ...(customerFields.length ? { klantgegevens_gezet: customerFields } : {}), ...(note !== undefined ? { opmerking_gezet: note !== "" } : {}) };
}
