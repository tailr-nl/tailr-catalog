import { addressFrom, couponCode, draftStatus, parseAddress, parseFieldValues, parseLines, parseShipping, percent, planLine, posInt, settings, summarize, type LineChange, type Row } from "./lib/orders";

/**
 * Een bestelling aanmaken als concept: status "pending" (wacht op betaling) of een conceptstatus
 * van de shop (instelling DRAFT_STATUSES, bijv. offerte), niet betaald. WooCommerce stuurt de
 * klant dan niets; dat gebeurt pas als iemand de status daarna wijzigt.
 *
 * 1. POST /orders met de producten en de klant. WooCommerce zet zelf de prijzen en de btw.
 *    Adres en contactgegevens van een bestaande klant (customer_id) neemt de code over uit
 *    WooCommerce; ze gaan alleen naar de bestelling, niet naar de AI.
 * 2. Zijn er eigen prijzen, een korting of eigen velden: PUT /orders/{id}. De prijzen kunnen pas
 *    na stap 1, omdat het btw-tarief per regel dan bekend is (voor shops met prijzen incl. btw).
 *    Eigen velden (instelling EXTRA_FIELDS) gaan ook in stap 2: een plugin die bij een nieuwe
 *    bestelling zelf een standaardwaarde zet, overschrijft ze dan niet.
 */
export default async function createOrder(args: Row, ctx: any) {
  const cfg = settings(ctx);
  const status = draftStatus(ctx, args.status, cfg);
  const lines = parseLines(ctx, args.lines, "create");
  const orderFields = parseFieldValues(ctx, args.fields, cfg.order, "fields");
  const lineFields = (Array.isArray(args.lines) ? args.lines : []).map((l: Row, i: number) => parseFieldValues(ctx, l?.fields, cfg.line, `lines[${i}].fields`));
  const anyFields = orderFields.length > 0 || lineFields.some((f: unknown[]) => f.length > 0);
  const orderDiscount = args.discount_percent === undefined || args.discount_percent === null ? undefined : percent(ctx, args.discount_percent, "discount_percent");
  const coupon = couponCode(ctx, args.coupon_code) || undefined;
  const anyDiscount = orderDiscount !== undefined || lines.some((l) => l.discount);
  if (coupon && anyDiscount) ctx.fail("invalid_input", "Use either coupon_code or discount_percent, not both: WooCommerce recalculates the lines when it applies a coupon");
  const shippingMethod = parseShipping(ctx, args.shipping_method);
  const billingInput = parseAddress(ctx, args.billing, "billing");
  const shippingInput = parseAddress(ctx, args.shipping, "shipping");
  let note: string | undefined;
  if (args.customer_note !== undefined && args.customer_note !== null && args.customer_note !== "") {
    if (typeof args.customer_note !== "string" || args.customer_note.length > 1000) ctx.fail("invalid_input", "customer_note must be text of at most 1000 characters");
    note = args.customer_note.trim();
  }

  const warnings: string[] = [];
  const body: Row = {
    status,
    set_paid: false,
    line_items: lines.map((l) => ({ product_id: l.product_id, ...(l.variation_id ? { variation_id: l.variation_id } : {}), quantity: l.quantity })),
  };

  let billing: Row = {};
  let shipping: Row = {};
  if (args.customer_id !== undefined && args.customer_id !== null) {
    const customerId = posInt(ctx, args.customer_id, "customer_id");
    let customer: Row;
    try {
      customer = (await ctx.request({ method: "GET", path: `/customers/${customerId}` })).data ?? {};
    } catch (e: any) {
      if (e?.status === 404) ctx.fail("not_found", `No customer with id ${customerId} (see list_customers)`);
      throw e;
    }
    body.customer_id = customerId;
    billing = addressFrom(customer.billing, true);
    if (!billing.email && typeof customer.email === "string" && customer.email) billing.email = customer.email.slice(0, 200);
    if (!billing.first_name && typeof customer.first_name === "string" && customer.first_name) billing.first_name = customer.first_name.slice(0, 200);
    if (!billing.last_name && typeof customer.last_name === "string" && customer.last_name) billing.last_name = customer.last_name.slice(0, 200);
    shipping = addressFrom(customer.shipping, false);
    // Een bestaande klant houdt zijn eigen e-mailadres op de bestelling
    const own = [billing.email, customer.email].flatMap((e) => (typeof e === "string" ? [e.trim().toLowerCase()] : []));
    if (billingInput?.email && !own.includes(billingInput.email.toLowerCase())) ctx.fail("invalid_input", "billing.email is not the email address of this customer in WooCommerce. Leave out billing.email to use the customer's own address, or leave out customer_id for a new customer");
    // Geen apart verzendadres bij de klant: het factuuradres
    if (!shipping.address_1) shipping = addressFrom(billing, false);
  }
  billing = { ...billing, ...billingInput };
  shipping = { ...shipping, ...shippingInput };
  if (shippingInput === undefined && body.customer_id === undefined && billingInput) shipping = addressFrom(billingInput, false);
  if (Object.keys(billing).length) body.billing = billing;
  if (Object.keys(shipping).length) body.shipping = shipping;
  if (!body.billing) warnings.push("The order has no customer details: give customer_id (see list_customers) or billing.");

  if (shippingMethod) body.shipping_lines = [shippingMethod];
  if (note) body.customer_note = note;

  const needsPrices = anyDiscount || lines.some((l) => l.price);
  if (coupon && !needsPrices) body.coupon_lines = [{ code: coupon }];

  const created: Row = (await ctx.request({ method: "POST", path: "/orders", body })).data ?? {};
  if (!Number.isInteger(created.id) || created.id < 1) ctx.fail("source_error", "WooCommerce did not return the new order");
  if (!needsPrices && !anyFields) return summarize(created, warnings, cfg);

  // Stap 2: eigen prijzen en korting op de regels die WooCommerce net maakte (zelfde volgorde)
  const made: Row[] = Array.isArray(created.line_items) ? created.line_items : [];
  const notApplied = (order: Row, why: string) => ({
    ...summarize(order, [...warnings, `The order was created as a draft with the standard prices, but the custom prices, discount or fields were NOT applied (${why}). Apply them with update_order or set_order_fields on order_id ${created.id}; do not create the order again.`], cfg),
    prijzen_toegepast: false,
  });
  if (made.length !== lines.length) return notApplied(created, "WooCommerce returned a different number of lines");
  const changes: Row[] = [];
  lines.forEach((want, i) => {
    const line = made[i]!;
    const change: LineChange | null = needsPrices ? planLine(created, line, { price: want.price, discount: want.discount ?? orderDiscount, resetDiscount: true }, warnings) : null;
    const meta = lineFields[i] ?? [];
    if (!change && !meta.length) return;
    // Alleen velden: de regel zelf blijft zoals WooCommerce hem maakte
    const base: Row = change ?? { id: Number(line.id), ...(Number(line.product_id) > 0 ? { product_id: Number(line.product_id) } : {}), ...(Number(line.variation_id) > 0 ? { variation_id: Number(line.variation_id) } : {}) };
    changes.push(meta.length ? { ...base, meta_data: meta } : base);
  });
  const withCoupon = Boolean(coupon) && needsPrices;
  if (!changes.length && !withCoupon && !orderFields.length) return { ...summarize(created, warnings, cfg), ...(needsPrices ? { prijzen_toegepast: true } : {}) };

  const update: Row = {};
  if (changes.length) update.line_items = changes;
  if (orderFields.length) update.meta_data = orderFields;
  if (withCoupon) update.coupon_lines = [{ code: coupon }];
  // Mislukt dit verzoek, dan meldt Tailr Core zelf dat de bestelling al is aangemaakt (completed_writes)
  const written = { order: orderFields, lines: new Map(made.flatMap((l, i) => (lineFields[i]?.length ? [[Number(l.id), lineFields[i]!] as const] : []))) };
  const final: Row = (await ctx.request({ method: "PUT", path: `/orders/${created.id}`, body: update })).data ?? {};
  return { ...summarize(final, warnings, cfg, written), ...(needsPrices ? { prijzen_toegepast: true } : {}) };
}
