import { describeFields, hasFields, posInt, readFields, settings, type Row } from "./lib/orders";

/**
 * De eigen velden op de regels van één bestelling, voor zover de beheerder ze bij de koppeling heeft
 * ingesteld (EXTRA_FIELDS). Gaat via get_order: die geeft de regels met hun velden, maar niet de velden
 * op de bestelling zelf, want daar zetten plugins ook klantgegevens in. Van de klant komt niets mee.
 */
export default async function getOrderLineFields(args: Row, ctx: any) {
  const cfg = settings(ctx);
  const orderId = posInt(ctx, args.order_id, "order_id");
  let order: Row;
  try {
    order = (await ctx.call("get_order", { id: orderId })) ?? {};
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", `No order with id ${orderId}`);
    throw e;
  }
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  return {
    id: order.id,
    nummer: short(String(order.number ?? order.id), 40),
    status: short(order.status, 40),
    regels: (Array.isArray(order.line_items) ? order.line_items : []).map((l: Row) => ({
      regel_id: l.id,
      product_id: l.product_id,
      naam: short(l.name, 200),
      aantal: l.quantity,
      velden: readFields(l.meta_data, cfg.line),
    })),
    beschikbare_velden: describeFields(cfg),
    ...(cfg.order.length ? { toelichting: "The values of fields on the order itself are not included; only apps can read them (get_order_fields)." } : {}),
    ...(hasFields(cfg) ? {} : { toelichting: "No extra fields are configured for this connection. An administrator can add them in the setting EXTRA_FIELDS." }),
  };
}
