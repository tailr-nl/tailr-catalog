/** metadata is vrije tekst van de eigen software. Alleen het ordernummer eruit gaat mee; de rest staat bij get_payment. */
const ORDER_KEYS = ["bestelling", "order", "order_id", "orderId", "order_number", "orderNumber", "reference"];
const ORDER = /^(?=.*[0-9])[A-Za-z0-9#][A-Za-z0-9#._-]{0,63}$/;

function orderOnly(metadata: unknown): unknown {
  let source = metadata;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      return undefined;
    }
  }
  if (!source || typeof source !== "object" || Array.isArray(source)) return undefined;
  const found = Object.entries(source).filter(([key, value]) =>
    ORDER_KEYS.includes(key) && (typeof value === "string" ? ORDER.test(value) : Number.isSafeInteger(value)));
  if (!found.length) return undefined;
  const out = Object.fromEntries(found);
  return typeof metadata === "string" ? JSON.stringify(out) : out;
}

// Controleer de hele pagina vóór vrijgave, ook als het token een vaste modus heeft.
export default async function listPayments(args: any, ctx: any) {
  if (args.testmode !== undefined && typeof args.testmode !== "boolean") {
    ctx.fail("invalid_input", "testmode must be a boolean");
  }
  const query: Record<string, string | number> = {};
  if (args.from) query.from = args.from;
  if (args.limit !== undefined) query.limit = args.limit;
  if (args.sort) query.sort = args.sort;
  const profile = args.profileId || ctx.vars.PROFILE_ID;
  if (profile) query.profileId = profile;
  if (args.testmode === true) query.testmode = "true";
  const headers = args.idempotency_key ? { "idempotency-key": args.idempotency_key } : {};
  const { data } = await ctx.request({ method: "GET", path: "/payments", query, headers });
  const payments = data?._embedded?.payments;
  if (!Array.isArray(payments)) ctx.fail("source_error", "Mollie returned an unexpected list of payments");
  const expected = args.testmode ? "test" : "live";
  for (const payment of payments) {
    if (payment?.mode !== expected) {
      ctx.fail("source_error", "Payment mode mismatch. Check the Mollie token and testmode. No payments returned.");
    }
    for (const key of ["webhookUrl", "redirectUrl", "cancelUrl", "_links", "billingAddress", "shippingAddress"]) delete payment[key];
    const order = orderOnly(payment.metadata);
    if (order === undefined) delete payment.metadata;
    else payment.metadata = order;
    if (payment.details) {
      for (const key of ["consumerName", "consumerAccount", "cardHolder", "cardNumber", "cardFingerprint", "paypalPayerId", "shippingAddress", "remainderDetails"]) {
        delete payment.details[key];
      }
    }
  }
  return data;
}
