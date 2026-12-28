// De webhook en de abonnementen van de bol-connector, tegen een nagebootst bol. Alle namen, ids en
// adressen zijn verzonnen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import connector from "../connectors/bol/connector.json" with { type: "json" };
import notifications from "../connectors/bol/webhooks/notifications.ts";
import listSubscriptions from "../connectors/bol/tools/list_subscriptions.ts";
import createSubscription from "../connectors/bol/tools/create_subscription.ts";
import testSubscription from "../connectors/bol/tools/test_subscription.ts";
import deleteSubscription from "../connectors/bol/tools/delete_subscription.ts";
import { makeCtx } from "./mock.mts";

// --- Webhook -----------------------------------------------------------------------------------

/** Staat overal waar bol persoonsgegevens, vrije tekst of iets vertrouwelijks kan teruggeven; mag nooit in een gebeurtenis. */
const PRIVATE = "PRIVATE";
const hook = connector.webhooks[0]!;
assert.equal(connector.webhooks.length, 1);
assert.deepEqual(hook.verify, {
  type: "public_key", algorithm: "rsa-sha256", header: "Signature",
  keys: {
    request: { path: "/retailer/subscriptions/signature-keys", headers: { Accept: "application/vnd.subscriptions.v11+json" } },
    list: "signatureKeys", id: "id", key: "publicKey",
  },
});
assert.ok(!("deliveryId" in hook), "bol stuurt geen id per aflevering");

const person = {
  salutation: PRIVATE, firstName: PRIVATE, surname: PRIVATE, streetName: PRIVATE, houseNumber: PRIVATE, zipCode: PRIVATE, city: PRIVATE,
  countryCode: PRIVATE, email: `${PRIVATE}@example.test`, company: PRIVATE, deliveryPhoneNumber: PRIVATE, vatNumber: PRIVATE,
};
const item = (extra = {}) => ({
  orderItemId: "2012345678", cancellationRequest: false, quantity: 2, quantityShipped: 0, quantityCancelled: 0, latestChangedDateTime: "2026-12-19T12:39:48+01:00",
  fulfilment: { method: "FBR", distributionParty: "RETAILER", latestDeliveryDate: "2026-12-22", expiryDate: "2026-12-27", timeFrameType: PRIVATE },
  offer: { offerId: "6ff736b5-cdd0-4150-8c67-78269ee986f5", reference: PRIVATE }, product: { ean: "8712345678906", title: `Product ${PRIVATE}` },
  unitPrice: 98765.43, totalPrice: 98765.43, commission: 98765.43, someNewField: PRIVATE, ...extra,
});
const order = (extra = {}) => ({
  orderId: "A123456789", pickupPoint: false, orderPlacedDateTime: "2026-12-19T12:39:48+01:00", shipmentDetails: person, billingDetails: person, orderItems: [item()], someNewField: PRIVATE, ...extra,
});
const shipment = (extra = {}) => ({
  shipmentId: "541757635", shipmentDateTime: "2026-12-19T10:55:37+01:00", shipmentReference: PRIVATE, order: { orderId: "A123456789", orderPlacedDateTime: "2026-12-18T10:55:37+01:00" },
  shipmentDetails: person, billingDetails: person, shipmentItems: [item({ cancellationRequest: undefined, quantityCancelled: undefined, latestChangedDateTime: undefined, quantityShipped: 2 })],
  transport: {
    transportId: "312778947", transporterCode: "TNT", trackAndTrace: PRIVATE, shippingLabelId: PRIVATE,
    transportEvents: [{ eventCode: "IN_TRANSIT", eventDateTime: "2026-12-19T11:00:00+01:00", note: PRIVATE }],
  }, ...extra,
});
const processStatus = (status: string, extra = {}) => ({
  processStatusId: "1234567", entityId: "2012345678", eventType: "CREATE_SHIPMENT", description: `Shipment for ${PRIVATE}`, status,
  errorMessage: PRIVATE, createTimestamp: "2026-12-19T11:00:00+01:00", links: [{ href: `https://api.bol.com/${PRIVATE}` }], ...extra,
});
const ORDER = "GET /retailer/orders/A123456789";
const SHIPMENT = "GET /retailer/shipments/541757635";
const PROCESS = "GET /shared/process-status/1234567";

const body = (resource: unknown, type: unknown, resourceId: unknown) => ({ retailerId: 1234567, timestamp: "2026-12-19T12:40:00+01:00", event: { resource, type, resourceId } });
const CREATED = body("ORDER", "ORDER_CREATED", "A123456789");
const CANCEL = body("ORDER", "ORDER_ITEM_CANCELLATION_REQUEST", "A123456789");
const TRANSPORT = body("SHIPMENT", "UPDATE_TRANSPORT_EVENT", "541757635");
const DONE = body("PROCESS_STATUS", "SUCCESS", "1234567");

const RECEIVED = "2026-12-19T12:00:00.000Z";
const LATER = "2026-12-19T12:02:30.000Z";

async function handle(content: unknown, routes: Record<string, any> = {}, now = RECEIVED) {
  const { ctx, requests } = makeCtx({ routes, now });
  const message = Object.freeze({ webhook: "notifications", verified: false, receivedAt: RECEIVED, contentType: "application/json", headers: {}, text: "", body: content });
  // ctx.now is in Tailr Core een ISO-tijd
  const run = (notifications as any).handle(message, { ...ctx, now }).finally(() => {
    // Alleen lezen, alleen wat het manifest toestaat, en hooguit één verzoek
    assert.ok(requests.length <= hook.limits.maxCalls);
    for (const r of requests) {
      assert.equal(r.method, "GET");
      assert.ok(hook.requests.some((q) => q.method === r.method && q.path === r.path.replace(/\/[^/]+$/, "/*")), r.path);
    }
  });
  const result: any = await run;
  if (result) {
    const text = JSON.stringify(result);
    assert.ok(hook.events.includes(result.type), result.type);
    assert.ok(!text.includes(PRIVATE) && !text.includes("98765"), text);
    assert.ok(!/https?:|@/.test(text), text);
    assert.equal(result.clearCache, undefined);
  }
  return { result, requests };
}
const rejects = (p: Promise<unknown>, want: { code?: string; status?: number }) =>
  assert.rejects(p, (e: any) => (want.code === undefined || e.code === want.code) && (want.status === undefined || e.status === want.status));

const requested = order({ orderItems: [item(), item({ orderItemId: "2012345679", cancellationRequest: true })] });
const seen = new Set<string>();
for (const [type, id, content, routes] of [
  ["order.created", "A123456789", CREATED, { [ORDER]: order() }],
  ["order.cancellation_requested", "A123456789", CANCEL, { [ORDER]: requested }],
  ["shipment.updated", "541757635", TRANSPORT, { [SHIPMENT]: shipment() }],
  ["process.succeeded", "1234567", DONE, { [PROCESS]: processStatus("SUCCESS") }],
  ["process.failed", "1234567", body("PROCESS_STATUS", "FAILURE", "1234567"), { [PROCESS]: processStatus("FAILURE") }],
  ["process.timed_out", "1234567", body("PROCESS_STATUS", "TIMEOUT", "1234567"), { [PROCESS]: processStatus("TIMEOUT") }],
  // De uitkomst komt van bol, niet uit het bericht
  ["process.failed", "1234567", DONE, { [PROCESS]: processStatus("FAILURE") }],
] as [string, string, unknown, Record<string, any>][]) {
  const { result, requests } = await handle(content, routes);
  assert.equal(result.type, type);
  assert.equal(result.id, id);
  assert.equal(requests.length, 1);
  seen.add(type);
}
assert.deepEqual([...seen].sort(), [...hook.events].sort());

const ITEM = {
  orderItemId: "2012345678", latestChangedDateTime: "2026-12-19T12:39:48+01:00", quantity: 2, quantityShipped: 0, quantityCancelled: 0, cancellationRequest: false,
  ean: "8712345678906", offerId: "6ff736b5-cdd0-4150-8c67-78269ee986f5", fulfilmentMethod: "FBR", latestDeliveryDate: "2026-12-22", expiryDate: "2026-12-27",
};
assert.deepEqual((await handle(CREATED, { [ORDER]: order() })).result.data, { orderId: "A123456789", orderPlacedDateTime: "2026-12-19T12:39:48+01:00", items: [ITEM] });
const { latestChangedDateTime: _t, quantityCancelled: _q, cancellationRequest: _c, ...shipped } = ITEM;
assert.deepEqual((await handle(TRANSPORT, { [SHIPMENT]: shipment() })).result.data, {
  shipmentId: "541757635", shipmentDateTime: "2026-12-19T10:55:37+01:00", orderId: "A123456789", orderPlacedDateTime: "2026-12-18T10:55:37+01:00",
  transportId: "312778947", transporterCode: "TNT", transportEvents: [{ eventCode: "IN_TRANSIT", eventDateTime: "2026-12-19T11:00:00+01:00" }], items: [{ ...shipped, quantityShipped: 2 }],
});
const PROCESS_DATA = { processStatusId: "1234567", entityId: "2012345678", eventType: "CREATE_SHIPMENT", status: "SUCCESS", createTimestamp: "2026-12-19T11:00:00+01:00" };
assert.deepEqual((await handle(DONE, { [PROCESS]: processStatus("SUCCESS") })).result.data, PROCESS_DATA);
// Volgens de specificatie mag processStatusId ontbreken
assert.deepEqual((await handle(DONE, { [PROCESS]: processStatus("SUCCESS", { processStatusId: null }) })).result.data, PROCESS_DATA);
// Vrije tekst op de plek van een id of code gaat niet mee
assert.deepEqual((await handle(DONE, { [PROCESS]: processStatus("SUCCESS", { entityId: "Someone Else", eventType: "someone@example.test" }) })).result.data,
  { processStatusId: "1234567", status: "SUCCESS", createTimestamp: "2026-12-19T11:00:00+01:00" });

// Een onbekend, misvormd of testbericht valt weg zonder verzoek aan bol
for (const content of [null, "text", 12, [], {}, { event: null }, { event: [] }, { event: "ORDER" }, CREATED.event,
  body("TEST", "NEW", "0c6573a2-a80c-48b7-a03e-d5939f1173fa"), body("PROCESS_STATUS", "TEST", "0c6573a2-a80c-48b7-a03e-d5939f1173fa"),
  body("OFFER_FOR_SALE", "OFFER_FOR_SALE", "1"), body("COMPETING_OFFER", "UPDATE", "1"), body("PRICE_STAR_BOUNDARY", "UPDATE", "1"),
  body("ORDER", "SUCCESS", "A123456789"), body("ORDER", "ORDER_CANCELLED", "A123456789"), body("SHIPMENT", "ORDER_CREATED", "1"), body("PROCESS_STATUS", "PENDING", "1"),
  body("toString", "ORDER_CREATED", "1"), body("__proto__", "ORDER_CREATED", "1"), body(["ORDER"], "ORDER_CREATED", "1"), body("ORDER", ["ORDER_CREATED"], "1"),
  body("ORDER", "ORDER_CREATED", undefined), body("ORDER", "ORDER_CREATED", 123), body("ORDER", "ORDER_CREATED", ["A123456789"]), body("ORDER", "ORDER_CREATED", ""),
  body("ORDER", "ORDER_CREATED", "../subscriptions"), body("ORDER", "ORDER_CREATED", "1?x=1"), body("ORDER", "ORDER_CREATED", "%2e%2e"), body("ORDER", "ORDER_CREATED", "1\n"),
  body("ORDER", "ORDER_CREATED", "A".repeat(65)),
]) {
  const { result, requests } = await handle(content);
  assert.equal(result, null, JSON.stringify(content));
  assert.equal(requests.length, 0);
}

// Wat bol niet bevestigt, gaat niet door: eerst opnieuw proberen, na twee minuten laten vallen
for (const [content, routes] of [
  [CREATED, {}], [CANCEL, {}], [TRANSPORT, {}], [DONE, {}],
  [CANCEL, { [ORDER]: order() }],
  [TRANSPORT, { [SHIPMENT]: shipment({ transport: { transportId: "1", transportEvents: [] } }) }],
  [TRANSPORT, { [SHIPMENT]: shipment({ transport: undefined }) }],
  [DONE, { [PROCESS]: processStatus("PENDING") }], [DONE, { [PROCESS]: processStatus("toString") }],
] as [unknown, Record<string, any>][]) {
  await rejects(handle(content, routes), { code: "source_error" });
  await rejects(handle(content, routes, "2026-12-19T12:00:31.000Z"), { code: "source_error" });
  assert.equal((await handle(content, routes, LATER)).result, null);
}

// Een fout bij bol blijft een fout, ook later, zodat Tailr Core het opnieuw probeert
for (const [content, route] of [[CREATED, ORDER], [CANCEL, ORDER], [TRANSPORT, SHIPMENT], [DONE, PROCESS]] as [unknown, string][]) {
  for (const status of [400, 401, 403, 429, 500, 503]) await rejects(handle(content, { [route]: { __status: status } }, LATER), { status });
  for (const answer of ["not json", [], {}]) await rejects(handle(content, { [route]: answer }, LATER), { code: "source_error" });
}
for (const [content, routes] of [
  [CREATED, { [ORDER]: order({ orderId: "B1" }) }], [CREATED, { [ORDER]: order({ orderItems: [null] }) }],
  [TRANSPORT, { [SHIPMENT]: shipment({ shipmentId: "1" }) }], [DONE, { [PROCESS]: processStatus("SUCCESS", { processStatusId: "1" }) }],
] as [unknown, Record<string, any>][]) await rejects(handle(content, routes, LATER), { code: "source_error" });

// --- Abonnementen ------------------------------------------------------------------------------

const TOKEN = "fake-token-0123456789-ABCDEFGHIJ";
const REMOVAL = "00000000-0000-4000-8000-000000000000";
const ADDRESS = `https://core.example.test/hooks/bol/${TOKEN}/notifications`;
const MEDIA = "application/vnd.subscriptions.v11+json";
const LEAK = [TOKEN, REMOVAL, "core.example.test", "other.example.test", "arn:aws", "projects/"];
const clean = (text: string) => LEAK.forEach((part) => assert.ok(!text.includes(part), text));

async function call(fn: any, args: any, routes: Record<string, any>) {
  const { ctx, log, requests } = makeCtx({ routes });
  try {
    const result = await fn(args, { ...ctx, connection: { slug: "bol", name: "bol" } });
    clean(JSON.stringify(result));
    return { result, requests };
  } catch (e: any) {
    clean(String(e.message));
    // Altijd een eigen fout, nooit die van bol (met het antwoord erin)
    assert.equal(e.data, undefined);
    throw Object.assign(e, { requests });
  } finally {
    clean(JSON.stringify(log));
  }
}
const manifest = (name: string): any => connector.scripts.find((s) => s.name === name);

const stored = (extra = {}) => ({ id: "1234", resources: ["ORDER"], eventDestination: ADDRESS, subscriptionType: "WEBHOOK", enabled: true, removalToken: REMOVAL, ...extra });
const LIST = "GET /retailer/subscriptions";
{
  const { result, requests } = await call(listSubscriptions, {}, { [LIST]: { subscriptions: [
    stored(),
    stored({ id: "2", eventDestination: `https://core.example.test/hooks/bol-2/${TOKEN}/notifications`, enabled: false, autoDisabledReason: "Webhook endpoint rejected the delivery (HTTP 403)" }),
    stored({ id: "3", eventDestination: "https://other.example.test/bol", enabled: undefined, resources: ["SHIPMENT", "PROCESS_STATUS"] }),
    stored({ id: "4", eventDestination: "projects/x/topics/y", subscriptionType: "GCP_PUBSUB" }),
    stored({ id: "5", eventDestination: "arn:aws:sqs:x", subscriptionType: "AWS_SQS", identity: "arn:aws:iam::1:role/x" }),
  ] } });
  assert.deepEqual(requests, [{ method: "GET", path: "/retailer/subscriptions", headers: { accept: MEDIA } }]);
  assert.equal(result.count, 5);
  assert.deepEqual(result.subscriptions[0], { subscription_id: "1234", kinds: ["ORDER"], destination_type: "WEBHOOK", for_this_connection: true, enabled: true });
  assert.deepEqual(result.subscriptions[1], {
    subscription_id: "2", kinds: ["ORDER"], destination_type: "WEBHOOK", for_this_connection: false, enabled: false,
    disabled_by_bol: true, disabled_reason: "Webhook endpoint rejected the delivery (HTTP 403)",
  });
  assert.equal(result.subscriptions[2].enabled, true);
  assert.deepEqual(result.subscriptions.slice(2).map((s: any) => s.for_this_connection), [false, false, false]);
}
assert.deepEqual((await call(listSubscriptions, {}, { [LIST]: {} })).result, { count: 0, subscriptions: [] });
// Staat het adres, of een deel ervan, in de reden van bol, dan blijft die weg
for (const reason of [`POST ${ADDRESS} failed`, `No route to core.example.test`, `Unknown path ${TOKEN}`, `Failed for token:${TOKEN}`, `x`.repeat(201), { text: TOKEN }]) {
  const { result } = await call(listSubscriptions, {}, { [LIST]: { subscriptions: [stored({ enabled: false, autoDisabledReason: reason })] } });
  assert.equal(result.subscriptions[0].disabled_by_bol, true);
  assert.equal(result.subscriptions[0].disabled_reason, null);
}

const CREATE = "POST /retailer/subscriptions";
const CREATE_NEW = "POST /retailer/subscriptions/with-removal-token";
const LOOK = { method: "GET", path: "/retailer/subscriptions", headers: { accept: MEDIA } };
{
  const { result, requests } = await call(createSubscription, { address: ` ${ADDRESS} `, kinds: ["order", "SHIPMENT", "ORDER"] }, { [CREATE]: (req: any) => ({ ...stored(), ...req.body }) });
  // Eerst kijken of het abonnement er al is; een 404 op de lijst telt als: nog geen enkel
  assert.deepEqual(requests, [LOOK, {
    method: "POST", path: "/retailer/subscriptions", headers: { accept: MEDIA, "content-type": MEDIA },
    body: { resources: ["ORDER", "SHIPMENT"], eventDestination: ADDRESS, subscriptionType: "WEBHOOK" },
  }]);
  assert.deepEqual(result, { subscription_id: "1234", kinds: ["ORDER", "SHIPMENT"], destination_type: "WEBHOOK", for_this_connection: true, enabled: true });
}
assert.deepEqual((await call(createSubscription, { address: ADDRESS }, { [CREATE]: stored() })).requests[1]!.body!.resources, ["ORDER", "SHIPMENT", "PROCESS_STATUS"]);
for (const address of [undefined, "", "https://other.example.test/bol", ADDRESS.replace("https", "http"), ADDRESS.replace("/bol/", "/bol-2/"), ADDRESS.replace(TOKEN, "<token>"), ADDRESS.replace(TOKEN, "••••••••"),
  ADDRESS.replace("/notifications", "/payments"), `${ADDRESS}?x=1`, `${ADDRESS}#x`, ADDRESS.replace("core.", `user:${TOKEN}@core.`), `${ADDRESS}\n${ADDRESS}`, [ADDRESS, ADDRESS]]) {
  await assert.rejects(call(createSubscription, { address }, { [CREATE]: stored() }), (e: any) => e.code === "invalid_input" && e.requests.length === 0, String(address));
}
for (const kinds of [[], "ORDER", ["OFFER_FOR_SALE"], ["TEST"], [""], [null], [ADDRESS]]) {
  await assert.rejects(call(createSubscription, { address: ADDRESS, kinds }, { [CREATE]: stored() }), (e: any) => e.code === "invalid_input" && e.requests.length === 0, String(kinds));
}

// Een nagebootst bol dat onthoudt welke abonnementen er zijn
function fakeBol(start: any[] = [], answer: (made: any) => any = (made) => made) {
  const items = [...start];
  let next = 100;
  const routes: Record<string, any> = {
    [LIST]: () => ({ subscriptions: items.map(({ removalToken: _hidden, ...item }) => item) }),
    [CREATE]: (req: any) => {
      const made = { id: String(++next), enabled: true, removalToken: REMOVAL, ...req.body };
      items.push(made);
      routes[`DELETE /retailer/subscriptions/${made.id}`] = () => { items.splice(items.indexOf(made), 1); return null; };
      return answer(made);
    },
  };
  return { items, routes };
}
const posts = (requests: any[]) => requests.filter((r) => r.method !== "GET").length;
const OTHERS = [
  stored({ id: "1", eventDestination: ADDRESS.replace(TOKEN, "older-token-0123456789-ABCDEF") }),
  stored({ id: "2", eventDestination: ADDRESS.replace("/bol/", "/bol-2/") }),
  stored({ id: "3", eventDestination: "https://other.example.test/bol" }),
  stored({ id: "4", subscriptionType: "GCP_PUBSUB" }),
];
{
  // Twee keer hetzelfde adres: één abonnement, hetzelfde id, en wat er al stond blijft staan
  const bol = fakeBol(OTHERS);
  const first = await call(createSubscription, { address: ADDRESS }, bol.routes);
  const again = await call(createSubscription, { address: ADDRESS, kinds: ["PROCESS_STATUS", "ORDER", "SHIPMENT"] }, bol.routes);
  assert.deepEqual(again.result, first.result);
  assert.deepEqual([posts(first.requests), posts(again.requests)], [1, 0]);
  assert.deepEqual(bol.items.map((s) => s.id), ["1", "2", "3", "4", "101"]);
  // Andere soorten op hetzelfde adres: niets wijzigen, wel zeggen
  await assert.rejects(call(createSubscription, { address: ADDRESS, kinds: ["ORDER"] }, bol.routes), (e: any) => e.code === "conflict" && posts(e.requests) === 0);
  bol.items.at(-1)!.enabled = false;
  await assert.rejects(call(createSubscription, { address: ADDRESS }, bol.routes), (e: any) => e.code === "conflict" && posts(e.requests) === 0);
}
{
  // Zoals Tailr Core het doet, met precies wat register en unregister zeggen: nieuw aanmelden, dan oud afmelden op id
  const { register, unregister } = hook;
  const fns: Record<string, any> = { create_subscription: createSubscription, delete_subscription: deleteSubscription };
  const bol = fakeBol(OTHERS);
  const signUp = async (token: string) => {
    const { result } = await call(fns[register.function], { ...register.input, [register.addressParam]: ADDRESS.replace(TOKEN, token) }, bol.routes);
    assert.equal(typeof result[register.idField], "string");
    return result[register.idField];
  };
  const old = await signUp(`${TOKEN}-1`);
  const fresh = await signUp(`${TOKEN}-2`);
  assert.notEqual(old, fresh);
  await call(fns[unregister.function], { [unregister.idParam]: old }, bol.routes);
  assert.deepEqual(bol.items.map((s) => s.id), ["1", "2", "3", "4", fresh]);
  assert.deepEqual(bol.items.at(-1)!.resources, ["ORDER", "SHIPMENT", "PROCESS_STATUS"]);
  assert.equal(manifest(register.function).params[register.addressParam].secret, true);
  assert.equal(manifest(register.function).audience, "api");
  // Elk verzoek staat in het manifest
  for (const path of ["GET /retailer/subscriptions", CREATE, CREATE_NEW]) assert.ok(manifest(register.function).requests.some((r: any) => `${r.method} ${r.path}` === path), path);
}
// Geen id in het antwoord (204, of een proces-status zoals in v10): opzoeken in de lijst
for (const answer of [null, {}, { processStatusId: "987", status: "PENDING" }]) {
  const bol = fakeBol(OTHERS, () => answer);
  const { result, requests } = await call(createSubscription, { address: ADDRESS }, bol.routes);
  assert.deepEqual(result, { subscription_id: "101", kinds: ["ORDER", "SHIPMENT", "PROCESS_STATUS"], destination_type: "WEBHOOK", for_this_connection: true, enabled: true });
  assert.equal(requests.length, 3);
  assert.ok(requests.length <= manifest("create_subscription").limits.maxCalls);
}
// Zoals de echte API op 20 december 2026: de oude route geeft 204, de nieuwe 405. De nieuwe wordt dan niet geprobeerd
{
  const bol = fakeBol(OTHERS, () => null);
  const { result, requests } = await call(createSubscription, { address: ADDRESS }, { ...bol.routes, [CREATE_NEW]: { __status: 405 } });
  assert.equal(result.subscription_id, "101");
  assert.deepEqual(requests.map((r: any) => `${r.method} ${r.path}`), [LIST, CREATE, LIST]);
}
// Haalt bol de oude route weg, dan de nieuwe. Bij elke andere weigering geen tweede poging
for (const __status of [404, 405, 410]) {
  const { result, requests } = await call(createSubscription, { address: ADDRESS }, { [LIST]: { subscriptions: [] }, [CREATE]: { __status }, [CREATE_NEW]: stored({ id: "77" }) });
  assert.equal(result.subscription_id, "77");
  assert.equal(posts(requests), 2);
}
for (const [__status, code] of [[400, "invalid_input"], [403, "source_auth_failed"], [409, "conflict"], [429, "rate_limited"], [500, "source_error"]] as const) {
  await assert.rejects(call(createSubscription, { address: ADDRESS }, { [LIST]: { subscriptions: [] }, [CREATE]: { __status }, [CREATE_NEW]: stored() }), (e: any) => e.code === code && posts(e.requests) === 1, String(__status));
}
{
  // bol toont het nieuwe abonnement pas bij de derde keer kijken na het aanmaken
  let looks = 0;
  const { result, requests } = await call(createSubscription, { address: ADDRESS }, { [LIST]: () => ({ subscriptions: ++looks > 3 ? [stored({ id: "88" })] : [] }), [CREATE]: null });
  assert.equal(result.subscription_id, "88");
  assert.ok(requests.length < manifest("create_subscription").limits.maxCalls);
}
// Staat het ook niet in de lijst, dan een duidelijke fout en nooit het id van een ander
await assert.rejects(call(createSubscription, { address: ADDRESS }, { [LIST]: { subscriptions: OTHERS }, [CREATE]: { processStatusId: "987" } }), (e: any) => e.code === "source_error" && /did not return its id/.test(e.message));
// Is de lijst niet te lezen, dan maakt de functie niets aan
await assert.rejects(call(createSubscription, { address: ADDRESS }, { [LIST]: { __status: 500 }, [CREATE]: stored() }), (e: any) => e.code === "source_error" && posts(e.requests) === 0);
// Staat bol geen tweede abonnement toe, dan blijft het oude staan
{
  const bol = fakeBol(OTHERS);
  await assert.rejects(call(createSubscription, { address: ADDRESS }, { ...bol.routes, [CREATE]: { __status: 409 } }), (e: any) => e.code === "conflict" && e.requests.length === 2);
  assert.equal(bol.items.length, OTHERS.length);
}

{
  const { result, requests } = await call(testSubscription, { subscription_id: "1234" }, { "POST /retailer/subscriptions/test/1234": { resourceId: "x", resource: "TEST", type: "NEW" } });
  assert.deepEqual(result, { sent: true, subscription_id: "1234" });
  assert.deepEqual(requests, [{ method: "POST", path: "/retailer/subscriptions/test/1234", headers: { accept: MEDIA } }]);
}
{
  const { result, requests } = await call(deleteSubscription, { subscription_id: "1234" }, { "DELETE /retailer/subscriptions/1234": null });
  assert.deepEqual(result, { deleted: true, subscription_id: "1234" });
  assert.deepEqual(requests, [{ method: "DELETE", path: "/retailer/subscriptions/1234", headers: { accept: MEDIA } }]);
}
for (const fn of [testSubscription, deleteSubscription]) {
  for (const id of [undefined, "", "../orders", "1/2", "1?x", "a".repeat(65)]) {
    await assert.rejects(call(fn, { subscription_id: id }, {}), (e: any) => e.code === "invalid_input" && e.requests.length === 0);
  }
}

// bol kan het adres herhalen in een fout; de functies geven die tekst nooit door (call controleert dat)
for (const [fn, args, route] of [
  [listSubscriptions, {}, LIST], [createSubscription, { address: ADDRESS }, CREATE],
  [testSubscription, { subscription_id: "1" }, "POST /retailer/subscriptions/test/1"], [deleteSubscription, { subscription_id: "1" }, "DELETE /retailer/subscriptions/1"],
] as [any, any, string][]) {
  for (const [status, code] of [[400, "invalid_input"], [401, "source_auth_failed"], [403, "source_auth_failed"], [404, "not_found"], [409, "conflict"], [415, "invalid_input"], [429, "rate_limited"], [500, "source_error"], [503, "source_error"]] as [number, string][]) {
    const echo = { __status: status, message: `refused ${ADDRESS}`, body: { detail: ADDRESS, violations: [{ name: "eventDestination", reason: ADDRESS }] } };
    await assert.rejects(call(fn, args, { [route]: echo }), (e: any) => e.code === code, `${route} ${status}`);
  }
  // Geen antwoord: ook die tekst kan een adres bevatten
  const broken = () => { throw Object.assign(new Error(`timeout ${ADDRESS}`), { code: "timeout" }); };
  await assert.rejects(call(fn, args, { [route]: broken }), (e: any) => e.code === "timeout");
}

// De AI ziet create_subscription niet, en de andere functies nemen geen adres aan
assert.equal(manifest("create_subscription").audience, "api");
for (const tool of [...connector.tools, ...connector.scripts] as any[]) {
  if (tool.name !== "create_subscription") assert.ok(!Object.keys(tool.params ?? {}).some((p) => /address|url|destination/i.test(p)), tool.name);
  assert.ok(!(tool.uses ?? []).includes("create_subscription"), tool.name);
}
assert.ok(!/removalToken|eventDestination/.test(readFileSync(new URL("../connectors/bol/context.md", import.meta.url), "utf8")));

// Alleen het adres dat Tailr Core met deze aanroep aanmeldt; een eigen aanroep heeft er geen
for (const [address, expectedAddress, ok] of [
  [ADDRESS, ADDRESS, true], [ADDRESS, null, false], [ADDRESS.replace(TOKEN, `${TOKEN}-x`), ADDRESS, false], [ADDRESS.replace("core.", "elsewhere."), ADDRESS, false],
] as const) {
  const { ctx, requests } = makeCtx({ routes: { [CREATE]: stored() } });
  const run = createSubscription({ address }, { ...ctx, connection: { slug: "bol" }, webhook: { expectedAddress } });
  if (ok) assert.equal((await run).subscription_id, "1234");
  else {
    await assert.rejects(run, (e: any) => e.code === "invalid_input" && !e.message.includes(TOKEN));
    assert.equal(requests.length, 0);
  }
}
