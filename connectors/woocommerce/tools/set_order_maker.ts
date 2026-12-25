import { LINE_IDS, orderFromLines, parseFieldValues, posInt, requireLineData, settings, summarize, type Row } from "./lib/orders";

const MAX_LINES = 50;
const FIELD = "maker";

/**
 * Alleen het eigen veld "maker" zetten, op de bestelling en/of op regels. Een smalle versie van
 * set_order_fields, zodat een app of gebruiker alleen dit mag (met een "altijd wel" op deze functie)
 * zonder schrijfrechten op de hele koppeling.
 *
 * Het veld komt uit EXTRA_FIELDS (naam "maker", write: true) en de waarde moet in zijn values staan.
 * Eén keer get_order_lines (bestaan de regels?) en één POST met alleen het veld. WooCommerce werkt een bestelling met
 * POST net zo bij als met PUT. Bewust POST: PUT /orders/<id> is het verzoek van update_order_status,
 * en daar volgt een verzoek het recht van (#380 in Tailr Core). Deze functie hoeft dat recht niet.
 */
export default async function setOrderMaker(args: Row, ctx: any) {
  const cfg = settings(ctx);
  const orderField = cfg.order.find((f) => f.name === FIELD);
  const lineField = cfg.line.find((f) => f.name === FIELD);
  if (!orderField?.write && !lineField?.write) ctx.fail("invalid_input", `This connection has no field "${FIELD}" that can be set. An administrator can add it in the setting EXTRA_FIELDS, with "write": true.`);
  const orderId = posInt(ctx, args.order_id, "order_id");
  if (args.maker === undefined) ctx.fail("invalid_input", 'maker is required ("" clears it)');

  const rawLines = args.line_ids;
  if (rawLines !== undefined && rawLines !== null && (!Array.isArray(rawLines) || rawLines.length > MAX_LINES)) ctx.fail("invalid_input", `line_ids must be a list of at most ${MAX_LINES} order lines`);
  const lineIds = ((rawLines as unknown[] | undefined) ?? []).map((v, i) => posInt(ctx, v, `line_ids[${i}]`));
  if (new Set(lineIds).size !== lineIds.length) ctx.fail("invalid_input", "line_ids lists the same order line twice");
  if (args.order !== undefined && args.order !== null && typeof args.order !== "boolean") ctx.fail("invalid_input", "order must be true or false");
  const onOrder = typeof args.order === "boolean" ? args.order : lineIds.length === 0;
  if (!onOrder && !lineIds.length) ctx.fail("invalid_input", "Nothing to set: give line_ids, or leave order out (or true) to set the maker on the order");

  // parseFieldValues controleert schrijfbaar, lengte en de toegestane waarden
  const orderMeta = onOrder ? parseFieldValues(ctx, { [FIELD]: args.maker }, orderField ? [orderField] : [], "maker") : [];
  if (onOrder && !orderMeta.length) ctx.fail("invalid_input", `The field "${FIELD}" cannot be set on the order for this connection. Give line_ids to set it per line.`);
  const lineMeta = lineIds.length ? parseFieldValues(ctx, { [FIELD]: args.maker }, lineField ? [lineField] : [], "maker") : [];
  if (lineIds.length && !lineMeta.length) ctx.fail("invalid_input", `The field "${FIELD}" cannot be set per line for this connection. Leave line_ids out to set it on the order.`);

  let order: Row;
  try {
    order = orderFromLines((await ctx.call("get_order_lines", { id: orderId })) ?? {});
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", `No order with id ${orderId}`);
    throw e;
  }
  if (lineIds.length) requireLineData(ctx, order, LINE_IDS);
  const existing: Row[] = Array.isArray(order.line_items) ? order.line_items : [];
  const lineItems = lineIds.map((id, i) => {
    const line = existing.find((l) => Number(l.id) === id);
    if (!line) ctx.fail("not_found", `line_ids[${i}]: this order has no line with line_id ${id} (regel_id in get_order_line_fields)`);
    requireLineData(ctx, order, LINE_IDS, existing.indexOf(line!));
    return { id, ...(Number(line!.product_id) > 0 ? { product_id: Number(line!.product_id) } : {}), ...(Number(line!.variation_id) > 0 ? { variation_id: Number(line!.variation_id) } : {}), meta_data: lineMeta };
  });

  const body: Row = {};
  if (orderMeta.length) body.meta_data = orderMeta;
  if (lineItems.length) body.line_items = lineItems;
  const updated: Row = (await ctx.request({ method: "POST", path: `/orders/${orderId}`, body })).data ?? {};

  const warnings: string[] = [];
  const before = typeof order.total === "string" ? order.total : null;
  const after = typeof updated.total === "string" ? updated.total : null;
  if (before !== null && after !== null && before !== after) warnings.push(`The order total changed from ${before.slice(0, 30)} to ${after.slice(0, 30)}: WooCommerce recalculated the order when the lines were saved. Tell the user.`);
  if (typeof order.status === "string" && typeof updated.status === "string" && order.status !== updated.status) warnings.push(`The status changed from ${order.status.slice(0, 40)} to ${updated.status.slice(0, 40)}: a plugin of the shop reacted to the new value. Tell the user.`);
  return { ...summarize(updated, warnings, cfg, { order: orderMeta, lines: new Map(lineIds.map((id) => [id, lineMeta])) }), gewijzigd: true };
}
