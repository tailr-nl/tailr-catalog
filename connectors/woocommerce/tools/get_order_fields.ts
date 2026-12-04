import { describeFields, hasFields, posInt, readFields, settings, type Row } from "./lib/orders";

/**
 * De eigen velden van één bestelling: wat plugins van de shop op de bestelling en op de regels
 * zetten, voor zover de beheerder ze bij de koppeling heeft ingesteld (EXTRA_FIELDS). Verder alleen
 * nummer, status, herkomst en de regels; geen gegevens van de klant.
 */
export default async function getOrderFields(args: Row, ctx: any) {
  const cfg = settings(ctx);
  const orderId = posInt(ctx, args.order_id, "order_id");
  let order: Row;
  try {
    order = (await ctx.request({ method: "GET", path: `/orders/${orderId}` })).data ?? {};
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", `No order with id ${orderId}`);
    throw e;
  }
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  return {
    id: order.id,
    nummer: short(String(order.number ?? order.id), 40),
    status: short(order.status, 40),
    herkomst: short(order.created_via, 60),
    velden: readFields(order.meta_data, cfg.order),
    regels: (Array.isArray(order.line_items) ? order.line_items : []).map((l: Row) => ({
      regel_id: l.id,
      product_id: l.product_id,
      naam: short(l.name, 200),
      aantal: l.quantity,
      velden: readFields(l.meta_data, cfg.line),
    })),
    beschikbare_velden: describeFields(cfg),
    ...(hasFields(cfg) ? {} : { toelichting: "No extra fields are configured for this connection. An administrator can add them in the setting EXTRA_FIELDS." }),
  };
}
