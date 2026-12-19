/**
 * Welke velden van bol in een gebeurtenis mogen. Een lijst van wat wel mag, zodat een nieuw veld bij
 * bol nooit vanzelf mee naar buiten gaat. Dus geen naam, adres, e-mail of telefoon, geen prijzen,
 * geen track-and-tracecode (daarmee is een pakket te volgen) en geen vrije tekst: producttitel,
 * eigen referentie, en de omschrijving en foutmelding van een verwerking.
 */

type Row = Record<string, any>;

/** Id's, codes en tijdstippen. Zonder spatie, / en @ past er geen naam, webadres of e-mailadres in. */
const SAFE = /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,63}$/;

export function isRow(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** De toegestane tekstvelden, aantallen en ja/nee-velden van een object. Wat ontbreekt of een andere vorm heeft, blijft weg. */
function pick(source: unknown, text: string[], counts: string[] = [], flags: string[] = []): Row {
  const out: Row = {};
  if (!isRow(source)) return out;
  for (const key of text) if (typeof source[key] === "string" && SAFE.test(source[key])) out[key] = source[key];
  for (const key of counts) if (Number.isSafeInteger(source[key])) out[key] = source[key];
  for (const key of flags) if (typeof source[key] === "boolean") out[key] = source[key];
  return out;
}

/** Een regel van een bestelling of zending. bol zet EAN, offerId en leverdatums in eigen objecten; hier staan ze plat. */
function itemFields(item: Row): Row {
  const { method, ...delivery } = pick(item.fulfilment, ["method", "latestDeliveryDate", "exactDeliveryDate", "expiryDate"]);
  return {
    ...pick(item, ["orderItemId", "latestChangedDateTime"], ["quantity", "quantityShipped", "quantityCancelled"], ["cancellationRequest"]),
    ...pick(item.product, ["ean"]),
    ...pick(item.offer, ["offerId"]),
    ...(method ? { fulfilmentMethod: method } : {}),
    ...delivery,
  };
}

export function orderFields(order: Row): Row {
  return { ...pick(order, ["orderId", "orderPlacedDateTime"]), items: order.orderItems.map(itemFields) };
}

export function shipmentFields(shipment: Row): Row {
  return {
    ...pick(shipment, ["shipmentId", "shipmentDateTime"]),
    ...pick(shipment.order, ["orderId", "orderPlacedDateTime"]),
    ...pick(shipment.transport, ["transportId", "transporterCode"]),
    transportEvents: shipment.transport.transportEvents.map((event: unknown) => pick(event, ["eventCode", "eventDateTime"])),
    items: shipment.shipmentItems.map(itemFields),
  };
}

/** entityId is het id van wat bol verwerkte, bijvoorbeeld een orderItemId bij CREATE_SHIPMENT */
export function processFields(process: Row): Row {
  return pick(process, ["entityId", "eventType", "status", "createTimestamp"]);
}
