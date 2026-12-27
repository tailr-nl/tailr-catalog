// De webhook van de MyParcel-connector, tegen een nagebootst MyParcel. Alle nummers en adressen zijn verzonnen.
import assert from "node:assert/strict";
import connector from "../connectors/myparcel/connector.json" with { type: "json" };
import shipments from "../connectors/myparcel/webhooks/shipments.ts";
import listSubscriptions from "../connectors/myparcel/tools/list_subscriptions.ts";
import createSubscription from "../connectors/myparcel/tools/create_subscription.ts";
import deleteSubscription from "../connectors/myparcel/tools/delete_subscription.ts";
import { fails, makeCtx } from "./mock.mts";

const hook = connector.webhooks[0]!;
assert.equal(connector.webhooks.length, 1);
assert.deepEqual(hook.verify, { type: "none" });

// --- Ontvangen ---------------------------------------------------------------------------------
const RECEIVED = "2026-12-22T12:00:00.000Z", LATER = "2026-12-22T12:02:30.000Z";
const body = (...hooks: unknown[]) => ({ data: { hooks } });
const change = { shipment_id: 101, account_id: 1, shop_id: 2, status: 2, barcode: "PRIVATE", shipment_reference_identifier: "PRIVATE" };
const found = (row = {}) => ({ data: { shipments: [{ id: 101, status: 7, barcode: "PRIVATE", recipient: { person: "PRIVATE" }, ...row }] } });

async function handle(content: unknown, routes: Record<string, any> = {}, now = RECEIVED) {
  const { ctx, requests } = makeCtx({ routes });
  const message = { webhook: "shipments", verified: false, receivedAt: RECEIVED, contentType: "application/json", headers: {}, text: "", body: content };
  return { result: await (shipments as any).handle(message, { ...ctx, now }), requests };
}

// De status komt van MyParcel, niet uit het bericht, en er gaat niets anders mee
for (const answer of [found(), { data: { search_results: found().data } }]) {
  const { result, requests } = await handle(body(change), { "GET /shipments/101": answer });
  assert.deepEqual(result, { type: "shipment.status_changed", id: "101", data: { shipment_id: 101, status: 7 } });
  assert.ok(hook.events.includes(result.type));
  assert.deepEqual(requests, [{ method: "GET", path: "/shipments/101" }]);
}
// Onbruikbaar: weg, zonder verzoek
for (const content of [null, "x", [], {}, { data: null }, { data: { hooks: {} } }, body(), body(null), body({ shipment_id: "101" }),
  body({ shipment_id: 0 }), body({ shipment_id: -1 }), body({ shipment_id: 1.5 }), body({ shipment_id: "../webhook_subscriptions" }), body({ shipment_ids: [101] })]) {
  const { result, requests } = await handle(content);
  assert.equal(result, null, JSON.stringify(content));
  assert.equal(requests.length, 0);
}
// Onbekend bij MyParcel: eerst opnieuw proberen, daarna laten vallen
for (const routes of [{}, { "GET /shipments/101": { data: { shipments: [] } } }]) {
  await fails(handle(body(change), routes), "source_error");
  assert.equal((await handle(body(change), routes, LATER)).result, null);
}
// Een ander antwoord is een fout, zodat Tailr Core het opnieuw probeert
for (const row of [{ id: 102 }, { status: null }, { status: "7" }]) await fails(handle(body(change), { "GET /shipments/101": found(row) }), "source_error");
await assert.rejects(handle(body(change), { "GET /shipments/101": { __status: 503 } }, LATER), (e: any) => e.status === 503);

// --- Aan- en afmelden --------------------------------------------------------------------------
const TOKEN = "0123456789abcdef0123456789abcdef";
const ADDRESS = `https://core.example.test/hooks/myparcel/${TOKEN}/shipments`;
const LIST = "GET /webhook_subscriptions", POST = "POST /webhook_subscriptions";
const listed = (...webhook_subscriptions: unknown[]) => ({ data: { webhook_subscriptions } });
const ours = { id: 3, hook: "shipment_status_change", url: ADDRESS.replace(TOKEN, "f".repeat(48)) };
const theirs = { id: 4, hook: "shipment_status_change", url: "https://shop.example.test/PRIVATE" };
const label = { ...theirs, id: 5, hook: "shipment_label_created" };
const setup = (routes: Record<string, any>) => {
  const made = makeCtx({ routes });
  return { ...made, ctx: { ...made.ctx, connection: { slug: "myparcel" } } };
};

for (const list of [listed(), listed(ours), listed(label), undefined]) {
  const { ctx, requests } = setup({ ...(list ? { [LIST]: list } : {}), [POST]: { data: { ids: [{ id: 9 }] } } });
  const result = await createSubscription({ address: ADDRESS }, ctx);
  assert.deepEqual(result, { subscription_id: "9", hook: "shipment_status_change", for_this_connection: true });
  assert.deepEqual(requests[1]!.body, { data: { webhook_subscriptions: [{ hook: "shipment_status_change", url: ADDRESS }] } });
}
// Een webhook van een ander systeem wordt nooit overschreven; zonder leesbare lijst melden we niets aan
for (const [list, code] of [[listed(theirs), "conflict"], [{ data: {} }, "source_error"], [{ __status: 400, message: ADDRESS }, "invalid_input"], [{ __status: 500 }, "source_error"]] as const) {
  const { ctx, requests } = setup({ [LIST]: list, [POST]: { data: { ids: [{ id: 9 }] } } });
  await fails(createSubscription({ address: ADDRESS }, ctx), code);
  assert.equal(requests.length, 1);
}
for (const address of [undefined, "", "https://evil.example.test/x", ADDRESS.replace("https", "http"), ADDRESS.replace("/hooks/myparcel/", "/hooks/other/"), ADDRESS.replace("abcdef", "ABCdef")]) {
  const { ctx, requests } = setup({});
  await fails(createSubscription({ address }, ctx), "invalid_input");
  assert.equal(requests.length, 0);
}
// Geen adres of token in een foutmelding of antwoord
for (const answer of [{ data: {} }, { data: { ids: [{ id: "9" }] } }, { __status: 422, message: ADDRESS }, { __status: 503, message: ADDRESS }]) {
  const { ctx } = setup({ [LIST]: listed(), [POST]: answer });
  await assert.rejects(createSubscription({ address: ADDRESS }, ctx), (e: any) => !e.message.includes(TOKEN));
}
{
  const { ctx } = setup({ [LIST]: listed(ours, theirs, label) });
  const result = await listSubscriptions({}, ctx);
  assert.deepEqual(result.subscriptions.map((s: any) => [s.subscription_id, s.for_this_connection]), [["3", true], ["4", false], ["5", false]]);
  assert.ok(!/https?:|PRIVATE/.test(JSON.stringify(result)));
}
{
  const { ctx, requests } = setup({ "DELETE /webhook_subscriptions/9": "" });
  assert.deepEqual(await deleteSubscription({ subscription_id: "9" }, ctx), { deleted: true, subscription_id: "9" });
  await fails(deleteSubscription({ subscription_id: "8" }, ctx), "not_found");
  for (const id of ["", "0", "9;8", "../shipments/1"]) await fails(deleteSubscription({ subscription_id: id }, ctx), "invalid_input");
  assert.equal(requests.length, 2);
}

// Alleen het adres dat Tailr Core met deze aanroep aanmeldt; een eigen aanroep heeft er geen
for (const [address, expectedAddress, ok] of [
  [ADDRESS, ADDRESS, true], [ADDRESS, null, false], [ADDRESS.replace(TOKEN, "e".repeat(32)), ADDRESS, false], [ADDRESS.replace("core.", "elsewhere."), ADDRESS, false],
] as const) {
  const { ctx, requests } = setup({ [LIST]: listed(), [POST]: { data: { ids: [{ id: 9 }] } } });
  const run = createSubscription({ address }, { ...ctx, webhook: { expectedAddress } });
  if (ok) assert.equal((await run).subscription_id, "9");
  else {
    await fails(run, "invalid_input");
    assert.equal(requests.length, 0);
  }
}
