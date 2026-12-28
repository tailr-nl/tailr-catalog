import { defineWebhook } from "@tailr/connector";
import type { WebhookContext, WebhookDefinition, WebhookEvent, WebhookMessage } from "@tailr/core";
import { isRow, orderFields, processFields, shipmentFields } from "./lib/fields";

/**
 * De meldingen van bol (Subscriptions API v11), allemaal op één adres:
 * { retailerId, timestamp, event: { resource, type, resourceId } }
 * https://api.bol.com/retailer/public/Retailer-API/v11/functional/subscriptions-api/supported-event-types.html
 *
 * Tailr Core controleert vooraf de handtekening van bol, met de openbare sleutel die bol via de API geeft.
 * In het bericht staat alleen dát er iets is, en bol kan het vaker sturen. Daarom gebruiken we alleen de
 * soort en het id, en geven we door wat bol zelf bevestigt. Elk bericht kost één verzoek.
 *
 * Er is geen clearCache: bestellingen, zendingen en verwerkingen bewaart Tailr Core niet, behalve
 * list_shipments, en daar staat de stand van het vervoer niet in.
 */

type Row = Record<string, any>;

/** Geen andere tekens, zodat het pad niet kan veranderen */
const ID = /^[0-9A-Za-z-]{1,64}$/;

/** De soorten die bol via een webhook stuurt. Een testbericht (TEST) staat er niet bij en valt dus weg. */
const KINDS: Record<string, string[]> = {
  ORDER: ["ORDER_CREATED", "ORDER_ITEM_CANCELLATION_REQUEST"],
  SHIPMENT: ["UPDATE_TRANSPORT_EVENT"],
  PROCESS_STATUS: ["SUCCESS", "FAILURE", "TIMEOUT"],
};
const PROCESS_EVENTS: Record<string, string> = { SUCCESS: "process.succeeded", FAILURE: "process.failed", TIMEOUT: "process.timed_out" };

/**
 * bol bevestigt het bericht (nog) niet. Kort na ontvangst kan bol zelf achterlopen: dan mislukt deze
 * poging, en Tailr Core probeert het na 30 seconden en 2 minuten opnieuw. Daarna valt het bericht weg,
 * zodat een verzonnen bericht hooguit drie verzoeken kost.
 */
const PATIENCE_MS = 2 * 60 * 1000;

function notConfirmed(message: WebhookMessage, ctx: WebhookContext): null {
  const age = new Date(ctx.now).getTime() - Date.parse(message.receivedAt);
  if (age < PATIENCE_MS) ctx.fail("source_error", "bol does not confirm this message yet");
  return null;
}

/** Het object bij bol, of undefined als bol het id niet kent. Andere fouten gaan door: Tailr Core probeert het dan opnieuw. */
async function read(ctx: WebhookContext, path: string): Promise<Row | undefined> {
  try {
    const { data } = await ctx.request({ method: "GET", path });
    if (!isRow(data)) ctx.fail("source_error", "bol returned an unexpected answer");
    return data;
  } catch (e: any) {
    if (e?.code === "not_found" || e?.status === 404) return undefined;
    throw e;
  }
}

async function order(id: string, type: string, message: WebhookMessage, ctx: WebhookContext): Promise<WebhookEvent | null> {
  const found = await read(ctx, `/retailer/orders/${id}`);
  if (!found) return notConfirmed(message, ctx);
  if (found.orderId !== id || !Array.isArray(found.orderItems) || !found.orderItems.every(isRow)) ctx.fail("source_error", "bol returned an unexpected order");
  if (type === "ORDER_CREATED") return { type: "order.created", id, data: orderFields(found) };
  if (!found.orderItems.some((item: Row) => item.cancellationRequest === true)) return notConfirmed(message, ctx);
  return { type: "order.cancellation_requested", id, data: orderFields(found) };
}

async function shipment(id: string, message: WebhookMessage, ctx: WebhookContext): Promise<WebhookEvent | null> {
  const found = await read(ctx, `/retailer/shipments/${id}`);
  if (!found) return notConfirmed(message, ctx);
  if (found.shipmentId !== id || !Array.isArray(found.shipmentItems) || !found.shipmentItems.every(isRow)) ctx.fail("source_error", "bol returned an unexpected shipment");
  const events = isRow(found.transport) ? found.transport.transportEvents : undefined;
  if (!Array.isArray(events) || !events.length) return notConfirmed(message, ctx);
  return { type: "shipment.updated", id, data: shipmentFields(found) };
}

async function process(id: string, message: WebhookMessage, ctx: WebhookContext): Promise<WebhookEvent | null> {
  const found = await read(ctx, `/shared/process-status/${id}`);
  if (!found) return notConfirmed(message, ctx);
  // Volgens de specificatie mag bol het id hier weglaten; staat het er, dan moet het kloppen
  if (String(found.processStatusId ?? id) !== id || typeof found.status !== "string") ctx.fail("source_error", "bol returned an unexpected process status");
  // De uitkomst komt van bol, niet uit het bericht. PENDING: bol is nog bezig
  const type = Object.hasOwn(PROCESS_EVENTS, found.status) ? PROCESS_EVENTS[found.status] : undefined;
  if (!type) return notConfirmed(message, ctx);
  return { type, id, data: { processStatusId: id, ...processFields(found) } };
}

export default defineWebhook({
  async handle(message, ctx) {
    const event = isRow(message.body) ? message.body.event : undefined;
    if (!isRow(event)) return null;
    const { resource, type, resourceId: id } = event;
    if (typeof resource !== "string" || typeof type !== "string" || typeof id !== "string" || !ID.test(id)) return null;
    if (!Object.hasOwn(KINDS, resource) || !KINDS[resource]!.includes(type)) return null;

    if (resource === "ORDER") return order(id, type, message, ctx);
    if (resource === "SHIPMENT") return shipment(id, message, ctx);
    return process(id, message, ctx);
  },
} satisfies WebhookDefinition);
