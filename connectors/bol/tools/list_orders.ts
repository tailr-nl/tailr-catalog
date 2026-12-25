import { boolOf, dateOf, get, intIn, num, oneOf, rethrow, type Row } from "./lib/bol";

const ORDER_ID = /^[0-9A-Za-z-]{1,40}$/;

/**
 * Bestellingen bij bol, één pagina (hooguit 50) per aanroep, zonder klantgegevens. De lijst van
 * bol geeft per regel alleen EAN en aantallen; met details (standaard aan) haalt de functie per
 * bestelling ook titel, prijs, commissie en de uiterste leverdatum op. Van de klant komt alleen
 * het land mee. Open bestellingen staan op uiterste leverdatum, vroegste eerst.
 */
export default async function listOrders(args: Row, ctx: any) {
  const status = oneOf(ctx, args.status, "status", ["OPEN", "SHIPPED", "ALL"], "OPEN");
  const method = oneOf(ctx, args.fulfilment_method, "fulfilment_method", ["FBR", "FBB", "ALL"], "FBR");
  const page = intIn(ctx, args.page, "page", 1, 1000, 1);
  const details = boolOf(ctx, args.details, "details") ?? true;
  const query: Row = { page, "fulfilment-method": method, status };
  if (args.changed_since !== undefined && args.changed_since !== null && args.changed_since !== "") {
    query["latest-change-date"] = dateOf(ctx, args.changed_since, "changed_since");
  }
  if (args.changed_in_last_minutes !== undefined && args.changed_in_last_minutes !== null && args.changed_in_last_minutes !== "") {
    query["change-interval-minute"] = intIn(ctx, args.changed_in_last_minutes, "changed_in_last_minutes", 1, 60, 60);
  }

  const data = await get(ctx, "/retailer/orders", query);
  const list: Row[] = Array.isArray(data.orders) ? data.orders : [];

  const orders: Row[] = [];
  for (const o of list) {
    const items: Row[] = (Array.isArray(o.orderItems) ? o.orderItems : []).map((i: Row) => ({
      order_item_id: i.orderItemId ?? null,
      ean: i.ean ?? null,
      fulfilment_method: i.fulfilmentMethod ?? null,
      fulfilment_status: i.fulfilmentStatus ?? null,
      quantity: num(i.quantity),
      quantity_shipped: num(i.quantityShipped),
      quantity_cancelled: num(i.quantityCancelled),
      cancellation_request: i.cancellationRequest ?? false,
      latest_changed: i.latestChangedDateTime ?? null,
    }));
    const order: Row = { order_id: o.orderId ?? null, placed: o.orderPlacedDateTime ?? null, items };
    if (details && typeof o.orderId === "string" && ORDER_ID.test(o.orderId)) {
      // Alleen het land van de klant; naam, adres, e-mail en telefoon geeft get_order_items niet.
      const d: Row = (await ctx.call("get_order_items", { order_id: o.orderId }).catch((e: any) => rethrow(ctx, e))) ?? {};
      order.country = d.country ?? null;
      order.pickup_point = d.pickupPoint ?? false;
      const byId = new Map<string, Row>();
      // get_order_items geeft per veld een lijst: plaats n hoort in elke lijst bij regel n
      const at = (field: string, n: number): any => (Array.isArray(d[field]) ? d[field][n] : undefined) ?? null;
      (Array.isArray(d.itemId) ? d.itemId : []).forEach((id: unknown, n: number) => {
        if (!id) return;
        byId.set(String(id), {
          title: at("itemTitle", n),
          offer_id: at("itemOfferId", n),
          offer_reference: at("itemOfferReference", n),
          unit_price: num(at("itemUnitPrice", n)),
          total_price: num(at("itemTotalPrice", n)),
          commission: num(at("itemCommission", n)),
          distribution_party: at("itemDistributionParty", n),
          latest_delivery_date: at("itemLatestDeliveryDate", n),
          exact_delivery_date: at("itemExactDeliveryDate", n),
          expiry_date: at("itemExpiryDate", n),
          time_frame_type: at("itemTimeFrameType", n),
        });
      });
      for (const item of items) {
        Object.assign(item, byId.get(String(item.order_item_id)) ?? {});
      }
      const deadlines = items
        .filter((i) => i.fulfilment_status !== "HANDLED")
        .map((i) => i.exact_delivery_date ?? i.latest_delivery_date)
        .filter(Boolean)
        .sort();
      order.deliver_by = deadlines[0] ?? null;
    }
    orders.push(order);
  }
  if (details && status === "OPEN") {
    orders.sort((a, b) => String(a.deliver_by ?? "9999").localeCompare(String(b.deliver_by ?? "9999")));
  }
  return {
    status,
    fulfilment_method: method,
    page,
    count: orders.length,
    orders,
    // bol geeft 50 per pagina en zegt niet of er meer zijn
    next_page: list.length >= 50 ? page + 1 : null,
  };
}
