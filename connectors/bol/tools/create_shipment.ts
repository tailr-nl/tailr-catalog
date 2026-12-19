import { V10, send, type Row } from "./lib/bol";

const ORDER_ITEM_ID = /^[0-9A-Za-z-]{1,64}$/;
const TRACK = /^[0-9A-Za-z-]{4,64}$/;

/**
 * Alle vervoerderscodes uit de documentatie van bol (Retailer API v10). bol mengt streepjes en
 * liggende streepjes; de lijst voorkomt dat een bijna goede code pas later als FAILURE terugkomt.
 */
export const TRANSPORTERS = [
  "TNT", "TNT_BRIEF", "TNT-EXTRA", "TNT-EXPRESS", "BPOST_BE", "BPOST_BRIEF", "BRIEFPOST", "BUDBEE", "COURIER", "CYCLOON",
  "DHL", "DHL_DE", "DHL-GLOBAL-MAIL", "DHL-SD", "DHLFORYOU", "DPD-BE", "DPD-NL", "DRAGONFLY", "DYL", "FEDEX_BE", "FEDEX_NL",
  "GLS", "GOFO", "HERMES", "OTHER", "PACKS", "PARCEL-NL", "PES", "TRANSMISSION", "TRUNKRS", "TSN", "UPS",
];

/**
 * Een zending melden (Retailer API v10, POST /retailer/shipments). Eén verzoek, voor regels van
 * één bestelling. bol verwerkt het later: het antwoord is een process_status_id, geen bewijs dat
 * het gelukt is. Zonder quantity neemt bol alles wat op de regel nog open staat.
 */
export default async function createShipment(args: Row, ctx: any) {
  const items = args.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
    ctx.fail("invalid_input", "items must be a list of 1 to 100 order items: [{ order_item_id, quantity }]");
  }
  const seen = new Set<string>();
  const orderItems = items.map((item: Row) => {
    const id = String(item?.order_item_id ?? "").trim();
    if (!ORDER_ITEM_ID.test(id)) ctx.fail("invalid_input", "order_item_id must be the order_item_id from list_orders");
    if (seen.has(id)) ctx.fail("invalid_input", `order_item_id ${id} is given twice`);
    seen.add(id);
    if (item.quantity === undefined || item.quantity === null) return { orderItemId: id };
    if (!Number.isInteger(item.quantity) || item.quantity < 1) ctx.fail("invalid_input", "quantity must be a whole number from 1");
    return { orderItemId: id, quantity: item.quantity };
  });

  const transporterCode = String(args.transporter_code ?? "").trim().toUpperCase();
  if (!TRANSPORTERS.includes(transporterCode)) ctx.fail("invalid_input", `transporter_code must be one of ${TRANSPORTERS.join(", ")}`);
  const transport: Row = { transporterCode };
  const track = String(args.track_and_trace ?? "").trim();
  if (track) {
    if (!TRACK.test(track)) ctx.fail("invalid_input", "track_and_trace must be the bare tracking code (4 to 64 letters, digits or dashes), not a link");
    transport.trackAndTrace = track;
  }
  const body: Row = { orderItems, transport };
  const reference = String(args.shipment_reference ?? "").trim();
  if (reference.length > 90) ctx.fail("invalid_input", "shipment_reference must be at most 90 characters");
  if (reference) body.shipmentReference = reference;

  const res = await send(ctx, "POST", "/retailer/shipments", body, "bol reports a conflict for this shipment", V10);
  return {
    accepted: true,
    process_status_id: res.data.processStatusId ?? null,
    status: res.data.status ?? null,
    error: res.data.errorMessage ?? null,
  };
}
