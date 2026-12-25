import { hasFields, LINE_IDS, orderFromLines, parseFieldValues, posInt, requireLineData, settings, summarize, type Row } from "./lib/orders";

const MAX_LINES = 50;

/**
 * Eigen velden van een bestelling of van regels zetten (bijv. wie het product maakt). Alleen velden
 * die de beheerder bij de koppeling schrijfbaar heeft gemaakt (EXTRA_FIELDS), met de waarden die
 * daar staan. Bedragen, aantallen en de status blijven zoals ze zijn.
 *
 * Eén keer get_order_lines (bestaan de regels?) en één PUT met alleen de velden.
 */
export default async function setOrderFields(args: Row, ctx: any) {
  const cfg = settings(ctx);
  if (!hasFields(cfg)) ctx.fail("invalid_input", "No extra fields are configured for this connection. An administrator can add them in the setting EXTRA_FIELDS.");
  const orderId = posInt(ctx, args.order_id, "order_id");
  const orderFields = parseFieldValues(ctx, args.fields, cfg.order, "fields");
  if (args.lines !== undefined && args.lines !== null && (!Array.isArray(args.lines) || args.lines.length > MAX_LINES)) ctx.fail("invalid_input", `lines must be a list of at most ${MAX_LINES} order lines`);
  const wanted = ((args.lines as Row[] | undefined) ?? []).map((raw, i) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) ctx.fail("invalid_input", `lines[${i}] must be an object with line_id and fields`);
    const meta = parseFieldValues(ctx, raw.fields, cfg.line, `lines[${i}].fields`);
    if (!meta.length) ctx.fail("invalid_input", `lines[${i}].fields is required`);
    return { line_id: posInt(ctx, raw.line_id, `lines[${i}].line_id`), meta };
  });
  if (!orderFields.length && !wanted.length) ctx.fail("invalid_input", "Nothing to set: give fields or lines");

  let order: Row;
  try {
    order = orderFromLines((await ctx.call("get_order_lines", { id: orderId })) ?? {});
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", `No order with id ${orderId}`);
    throw e;
  }
  if (wanted.length) requireLineData(ctx, order, LINE_IDS);
  const existing: Row[] = Array.isArray(order.line_items) ? order.line_items : [];
  const seen = new Set<number>();
  const lineItems = wanted.map((w, i) => {
    const line = existing.find((l) => Number(l.id) === w.line_id);
    if (!line) ctx.fail("not_found", `lines[${i}]: this order has no line with line_id ${w.line_id} (regel_id in get_order_line_fields)`);
    requireLineData(ctx, order, LINE_IDS, existing.indexOf(line!));
    if (seen.has(w.line_id)) ctx.fail("invalid_input", `lines[${i}]: the same order line is listed twice`);
    seen.add(w.line_id);
    return { id: w.line_id, ...(Number(line!.product_id) > 0 ? { product_id: Number(line!.product_id) } : {}), ...(Number(line!.variation_id) > 0 ? { variation_id: Number(line!.variation_id) } : {}), meta_data: w.meta };
  });

  const body: Row = {};
  if (orderFields.length) body.meta_data = orderFields;
  if (lineItems.length) body.line_items = lineItems;
  const updated: Row = (await ctx.request({ method: "PUT", path: `/orders/${orderId}`, body })).data ?? {};

  const warnings: string[] = [];
  const before = typeof order.total === "string" ? order.total : null;
  const after = typeof updated.total === "string" ? updated.total : null;
  if (before !== null && after !== null && before !== after) warnings.push(`The order total changed from ${before.slice(0, 30)} to ${after.slice(0, 30)}: WooCommerce recalculated the order when the lines were saved. Tell the user.`);
  if (typeof order.status === "string" && typeof updated.status === "string" && order.status !== updated.status) warnings.push(`The status changed from ${order.status.slice(0, 40)} to ${updated.status.slice(0, 40)}: a plugin of the shop reacted to the new value. Tell the user.`);
  return { ...summarize(updated, warnings, cfg, { order: orderFields, lines: new Map(wanted.map((w) => [w.line_id, w.meta])) }), gewijzigd: true };
}
