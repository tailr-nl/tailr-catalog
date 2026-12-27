import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import connector from "../connectors/mollie/connector.json" with { type: "json" };
import payments from "../connectors/mollie/webhooks/payments.ts";
import events from "../connectors/mollie/webhooks/events.ts";
import { makeCtx } from "./mock.mts";

/** Staat overal waar Mollie persoonsgegevens, vrije tekst of een adres kan teruggeven; mag nooit in een gebeurtenis. */
const PRIVATE = "PRIVATE";
const SECRETS = {
  description: `Order for ${PRIVATE}`, webhookUrl: `https://core.example.test/hooks/mollie/${PRIVATE}/payments`,
  redirectUrl: `https://shop.example.test/?key=${PRIVATE}`, cancelUrl: `https://shop.example.test/${PRIVATE}`,
  billingAddress: { givenName: PRIVATE, email: `${PRIVATE}@example.test` }, shippingAddress: { streetAndNumber: PRIVATE },
  details: { consumerName: PRIVATE, consumerAccount: PRIVATE, cardNumber: PRIVATE }, recipient: { email: PRIVATE },
  recipientIdentifier: PRIVATE, memo: PRIVATE, someNewField: PRIVATE,
  _links: { checkout: { href: `https://www.mollie.com/checkout/${PRIVATE}` }, self: { href: PRIVATE } },
};
const eur = (value: string) => ({ currency: "EUR", value });
const hook = (name: string) => connector.webhooks.find(w => w.name === name)!;

function message(webhook: string, body: unknown, verified = false) {
  return Object.freeze({ webhook, verified, receivedAt: "2026-12-19T12:00:00.000Z", contentType: null, headers: {}, text: "", body });
}

// --- Klassiek: webhookUrl ----------------------------------------------------------------------

const payment = (status: string, extra = {}) => ({
  resource: "payment", id: "tr_abc123", mode: "live", status, method: "ideal", amount: eur("10.00"), createdAt: "2026-12-19T11:00:00+00:00",
  metadata: { order_id: 10434, customer: PRIVATE }, ...SECRETS, ...extra,
});
const refund = (status: string, id = "re_1") => ({ id, status, amount: eur("4.00"), createdAt: "2026-12-19T11:30:00+00:00", ...SECRETS });
const chargeback = (reversedAt: string | null) => ({ id: "chb_1", amount: eur("10.00"), createdAt: "2026-12-19T11:40:00+00:00", reversedAt, reason: { description: PRIVATE }, ...SECRETS });

async function classic(body: unknown, routes: Record<string, any> = {}) {
  const { ctx, requests } = makeCtx({ routes });
  const result: any = await payments.handle(message("payments", body), ctx as any);
  // Alleen lezen, en alleen wat het manifest toestaat
  for (const r of requests) {
    const path = r.path.replace("tr_abc123", "*");
    assert.ok(hook("payments").requests.some(q => q.method === r.method && q.path === path), `${r.method} ${r.path}`);
    assert.equal(r.method, "GET");
  }
  if (result) {
    assert.ok(hook("payments").events.includes(result.type), result.type);
    assert.ok(!JSON.stringify(result).includes(PRIVATE), JSON.stringify(result));
    assert.ok(!/https?:|@/.test(JSON.stringify(result)));
  }
  return { result, requests };
}
const source = (p: any, refunds: any[] = [], chargebacks: any[] = []) => ({
  "GET /payments/tr_abc123": p,
  "GET /payments/tr_abc123/refunds": { _embedded: { refunds } },
  "GET /payments/tr_abc123/chargebacks": { _embedded: { chargebacks } },
});
const ID = { id: "tr_abc123" };

const seen = new Set<string>();
for (const [type, p, refunds, chargebacks] of [
  ["payment.paid", payment("paid"), [], []],
  ["payment.authorized", payment("authorized"), [], []],
  ["payment.failed", payment("failed"), [], []],
  ["payment.expired", payment("expired"), [], []],
  ["payment.canceled", payment("canceled"), [], []],
  ["payment.refunded", payment("paid"), [refund("processing")], []],
  ["payment.refunded", payment("paid"), [refund("failed"), refund("refunded", "re_2")], []],
  ["payment.refund_failed", payment("paid"), [refund("failed")], []],
  ["payment.charged_back", payment("paid"), [refund("refunded")], [chargeback(null)]],
  // Nog niet verwerkt, geannuleerd of teruggedraaid: er is geen geld terug naar de klant
  ["payment.paid", payment("paid"), [refund("queued"), refund("pending"), refund("canceled")], []],
  ["payment.paid", payment("paid"), [], [chargeback("2026-12-19T11:50:00+00:00")]],
] as const) {
  const { result, requests } = await classic(ID, source(p, [...refunds], [...chargebacks]));
  assert.equal(result.type, type);
  assert.equal(result.id, "tr_abc123");
  assert.equal(result.clearCache, true);
  assert.equal(requests.length, p.status === "paid" ? 3 : 1);
  seen.add(type);
}
assert.deepEqual([...seen].sort(), [...hook("payments").events].sort());

{
  const { result } = await classic(ID, source(payment("paid", { amountRefunded: eur("4.00"), paidAt: "2026-12-19T11:01:00+00:00" }), [refund("refunded")]));
  assert.deepEqual(result.data, {
    id: "tr_abc123", resource: "payment", mode: "live", status: "paid", method: "ideal",
    createdAt: "2026-12-19T11:00:00+00:00", paidAt: "2026-12-19T11:01:00+00:00",
    amount: eur("10.00"), amountRefunded: eur("4.00"), reference: "10434",
    refunds: [{ id: "re_1", status: "refunded", amount: eur("4.00"), createdAt: "2026-12-19T11:30:00+00:00" }],
    chargebacks: [],
  });
}

// Een ordernummer uit metadata mag mee, vrije tekst niet
for (const [metadata, reference] of [
  ['{"order_id":12345}', "12345"],
  [{ orderNumber: "WEB-2026.17" }, "WEB-2026.17"],
  [{ order_id: "someone@example.test" }, undefined],
  [{ reference: "Order of Someone 12" }, undefined],
  ["12345", undefined],
  [null, undefined],
  [["order_id"], undefined],
] as const) {
  const { result } = await classic(ID, source(payment("failed", { metadata })));
  assert.equal(result.data.reference, reference);
}

// Een misvormd of ander id valt weg zonder verzoek aan Mollie
for (const body of [null, "tr_abc123", [], {}, { id: "" }, { id: 12 }, { id: ["tr_abc123", "tr_def"] }, { id: "ord_abc123" }, { id: "pl_abc123" },
  { id: "tr_" }, { id: "tr_abc/../../customers" }, { id: "tr_abc?x=1" }, { id: "tr_abc\n" }, { id: `tr_${"a".repeat(65)}` }]) {
  const { result, requests } = await classic(body);
  assert.equal(result, null);
  assert.equal(requests.length, 0);
}
// Een id dat Mollie niet kent, en een stand waarvoor Mollie niet hoort te bellen
assert.equal((await classic(ID)).result, null);
for (const status of ["open", "pending", "toString", "new-status"]) assert.equal((await classic(ID, source(payment(status)))).result, null);

// Een fout bij Mollie blijft een fout, zodat Tailr Core het opnieuw probeert
for (const status of [401, 403, 429, 500, 503]) {
  for (const path of Object.keys(source(null))) {
    await assert.rejects(classic(ID, { ...source(payment("paid")), [path]: { __status: status } }), (e: any) => e.status === status);
  }
}
for (const routes of [source("not json"), source({ ...payment("paid"), id: "tr_other" }), { ...source(payment("paid")), "GET /payments/tr_abc123/refunds": {} }]) {
  await assert.rejects(classic(ID, routes), (e: any) => e.code === "source_error");
}

// --- Nieuw: ondertekend ------------------------------------------------------------------------

assert.deepEqual(hook("events").verify, {
  type: "hmac", header: "X-Mollie-Signature", algorithm: "sha256", encoding: "hex", prefix: "sha256=", secretVar: "WEBHOOK_SECRET",
});
assert.deepEqual(hook("events").deliveryId, { field: "id" });
const secret = connector.vars.find(v => v.name === "WEBHOOK_SECRET")!;
assert.equal(secret.secret, true);
assert.equal(secret.required, false);

async function signed(body: unknown, verified = true) {
  const { ctx, requests } = makeCtx({ routes: {} });
  const result: any = await (events as any).handle(message("events", body, verified), ctx);
  assert.equal(requests.length, 0);
  assert.ok(!JSON.stringify(result).includes(PRIVATE), JSON.stringify(result));
  assert.ok(!/https?:|@/.test(JSON.stringify(result)));
  return result;
}
const event = (type: string, entityId: string, entity?: any) => ({
  resource: "event", id: "event_1", type, entityId, createdAt: "2026-12-19T11:00:00.0Z",
  ...(entity ? { _embedded: { entity: { id: entityId, ...SECRETS, ...entity } } } : {}), _links: SECRETS._links,
});

for (const type of hook("events").events) {
  const result = await signed(event(type, "re_1", { resource: "refund", paymentId: "tr_1", status: "refunded", amount: eur("4.00") }));
  assert.equal(result.type, type);
  assert.equal(result.id, "re_1");
  assert.equal(result.clearCache, true);
  assert.deepEqual(result.data, {
    id: "re_1", eventId: "event_1", occurredAt: "2026-12-19T11:00:00.0Z", resource: "refund", status: "refunded", paymentId: "tr_1", amount: eur("4.00"),
  });
}
// Zonder het object (simple payload), en met een ander object dan het bericht noemt
const bare = { id: "pl_1", eventId: "event_1", occurredAt: "2026-12-19T11:00:00.0Z" };
assert.deepEqual((await signed(event("payment-link.paid", "pl_1"))).data, bare);
assert.deepEqual((await signed(event("payment-link.paid", "pl_1", { id: "pl_2", status: "paid" }))).data, bare);
// Onbekende soorten (ook een testbericht), een onleesbaar bericht en een bericht zonder handtekening
for (const body of [null, "text", [], {}, event("hook.ping", "hook_1"), event("business-account-transfer.failed", "batr_1"), event("toString", "tr_1"),
  { ...event("payment.paid", "tr_1"), entityId: undefined }, event("payment.paid", "https://example.test/")]) assert.equal(await signed(body), null);
assert.equal(await signed(event("payment.paid", "tr_1"), false), null);

// --- Antwoorden van functies: geen adressen met een token (#122, #174) -------------------------

const TOKEN = "fake-token-in-address";
const url = `https://core.example.test/hooks/mollie/${TOKEN}/payments?mollie_webhook_secret=${TOKEN}`;
const urls = { webhookUrl: url, redirectUrl: url, cancelUrl: url };
const link = { id: "pl_1", webhookUrl: url, redirectUrl: url };
const subscription = { id: "sub_1", webhookUrl: url };
const withPayment = { id: "x_1", _embedded: { payment: { id: "tr_1", ...urls } } };
const endpoint = { id: "hook_1", name: "Core", url, webhookSecret: TOKEN };
const session = { id: "sess_1", redirectUrl: url, cancelUrl: url, payment: { webhookUrl: url, description: "x" } };
const { register, unregister } = hook("events") as any;
/** Elk antwoord van Mollie waar volgens de API-specificatie zo'n adres in kan staan */
const ANSWERS: Record<string, any> = {
  ...Object.fromEntries(["get_payment", "create_payment", "update_payment", "cancel_payment", "create_customer_payment"].map(n => [n, { id: "tr_1", ...urls }])),
  ...Object.fromEntries(["get_payment_link", "create_payment_link", "update_payment_link"].map(n => [n, link])),
  ...Object.fromEntries(["get_subscription", "create_subscription", "update_subscription", "cancel_subscription"].map(n => [n, subscription])),
  ...Object.fromEntries(["list_customer_payments", "list_subscription_payments", "list_payment_link_payments", "list_settlement_payments"].map(n => [n, { _embedded: { payments: [{ id: "tr_1", ...urls }] } }])),
  list_payment_links: { _embedded: { payment_links: [link] } },
  list_subscriptions: { _embedded: { subscriptions: [subscription] } },
  list_all_subscriptions: { _embedded: { subscriptions: [subscription] } },
  create_checkout_session: session, get_checkout_session: session,
  get_payment_refund: withPayment, get_payment_chargeback: withPayment, get_capture: withPayment,
  list_refunds: { _embedded: { refunds: [withPayment] } }, list_payment_refunds: { _embedded: { refunds: [withPayment] } }, list_settlement_refunds: { _embedded: { refunds: [withPayment] } },
  list_chargebacks: { _embedded: { chargebacks: [withPayment] } }, list_payment_chargebacks: { _embedded: { chargebacks: [withPayment] } }, list_settlement_chargebacks: { _embedded: { chargebacks: [withPayment] } },
  list_payment_captures: { _embedded: { captures: [withPayment] } }, list_settlement_captures: { _embedded: { captures: [withPayment] } },
  get_webhook_event: { id: "event_1", _embedded: { entity: { id: "tr_1", ...urls } } },
  get_webhook: endpoint, update_webhook: endpoint, list_webhooks: { _embedded: { webhooks: [endpoint] } },
};
/** Zoals applyTransform in Tailr Core: een pad loopt vanzelf door lijsten */
function remove(target: any, [head, ...rest]: string[]): void {
  if (Array.isArray(target)) return target.forEach(item => remove(item, [head!, ...rest]));
  if (target === null || typeof target !== "object") return;
  if (rest.length) remove(target[head!], rest);
  else delete target[head!];
}
for (const [name, answer] of Object.entries(ANSWERS)) {
  const tool: any = connector.tools.find(t => t.name === name);
  assert.ok(tool, name);
  const data = structuredClone(answer);
  for (const path of tool.transform?.exclude ?? []) remove(data, path.split("."));
  assert.ok(!JSON.stringify(data).includes(TOKEN), `${name}: ${JSON.stringify(data)}`);
  assert.ok(/"id":/.test(JSON.stringify(data)), name);
  assert.equal(tool.transform.onError, "fail", name);
}
// Een functie die zo'n adres aanneemt, krijgt het van Mollie ook terug
for (const tool of connector.tools) {
  if (/webhookUrl|redirectUrl|cancelUrl/.test(JSON.stringify(tool.params))) assert.ok(tool.name in ANSWERS, tool.name);
}

import createWebhook from "../connectors/mollie/tools/create_webhook.ts";
import listPayments from "../connectors/mollie/tools/list_payments.ts";
{
  const { ctx } = makeCtx({ routes: { "GET /payments": { _embedded: { payments: [{ id: "tr_1", mode: "live", ...urls }] } } } });
  assert.deepEqual((await listPayments({}, ctx))._embedded.payments, [{ id: "tr_1", mode: "live" }]);
}

// Het webhookgeheim en het adres komen niet in de code of de uitleg voor de AI terecht
for (const file of ["webhooks/payments.ts", "webhooks/events.ts", "webhooks/lib/fields.ts", "context.md"]) {
  assert.ok(!readFileSync(new URL(`../connectors/mollie/${file}`, import.meta.url), "utf8").includes("WEBHOOK_SECRET"), file);
}

// --- Aanmelden bij Mollie (register en unregister) ---------------------------------------------

const toolOf = (name: string): any => [...connector.tools, ...connector.scripts].find(t => t.name === name);
{
  assert.ok(!("register" in hook("payments")), "payments gaat per betaling");
  assert.deepEqual(register.input.eventTypes, hook("events").events);
  const create = toolOf(register.function);
  assert.equal(create.audience, "api");
  assert.equal(create.params[register.addressParam].secret, true);
  for (const name of Object.keys(register.input)) assert.ok(create.params[name], name);
  for (const [name, param] of Object.entries<any>(create.params)) if (param.required) assert.ok(name === register.addressParam || name in register.input, name);
  const allowed = create.params.eventTypes.schema.items.enum;
  for (const type of register.input.eventTypes) assert.ok(allowed.includes(type), type);
  assert.equal(register.secretField, "webhookSecret");
  assert.equal((hook("events").verify as any).secretVar, "WEBHOOK_SECRET");
  assert.ok(toolOf(unregister.function).params[unregister.idParam].required);
}
{
  // Een nagebootst Mollie: vervangen is eerst nieuw aanmelden, dan oud verwijderen op id. Alleen het aanmaken geeft het geheim.
  const hooks: any[] = [{ id: "hook_other", name: "Shop", url: "https://other.example.test/mollie", webhookSecret: "fake-other" }];
  let next = 0;
  assert.equal(register.function, "create_webhook");
  assert.deepEqual(toolOf("create_webhook").requests, [{ method: "POST", path: "/webhooks" }]);
  const { ctx, requests } = makeCtx({ routes: { "POST /webhooks": ({ body }: any) => {
    hooks.push({ resource: "webhook", id: `hook_${++next}`, status: "enabled", webhookSecret: `fake-secret-${next}`, ...body });
    return structuredClone(hooks.at(-1));
  } } });
  const signUp = (token: string) => {
    const args = { ...register.input, [register.addressParam]: `https://core.example.test/hooks/mollie/${token}/events` };
    for (const key of Object.keys(args)) assert.ok(toolOf(register.function).params[key], key);
    return createWebhook(args, { ...ctx, webhook: { expectedAddress: args.url } });
  };
  const run = (name: string, args: any) => {
    const tool = toolOf(name);
    assert.deepEqual([tool.method, tool.path], ["DELETE", "/webhooks/{webhookId}"]);
    hooks.splice(hooks.findIndex(h => h.id === args.webhookId), 1);
  };
  const old: any = await signUp("fake-token-1");
  const fresh: any = await signUp("fake-token-2");
  assert.deepEqual(requests[0]!.body, { ...register.input, url: "https://core.example.test/hooks/mollie/fake-token-1/events" });
  for (const answer of [old, fresh]) assert.ok(!JSON.stringify(answer).includes("fake-token"), JSON.stringify(answer));
  assert.deepEqual([old[register.idField], old[register.secretField]], ["hook_1", "fake-secret-1"]);
  assert.deepEqual([fresh[register.idField], fresh[register.secretField]], ["hook_2", "fake-secret-2"]);
  run(unregister.function, { [unregister.idParam]: old[register.idField] });
  assert.deepEqual(hooks.map(h => h.id), ["hook_other", "hook_2"]);

  // Alleen het adres dat Tailr Core met deze aanroep aanmeldt; een eigen aanroep heeft er geen
  const url = "https://core.example.test/hooks/mollie/fake-token-3/events";
  for (const expectedAddress of [null, url.replace("token-3", "token-4")]) {
    await assert.rejects(createWebhook({ ...register.input, url }, { ...ctx, webhook: { expectedAddress } }), (e: any) => e.code === "invalid_input" && !e.message.includes("fake-token"));
  }
  assert.equal(requests.length, 2);
  // Een oudere Tailr Core geeft het adres niet mee
  assert.equal((await createWebhook({ ...register.input, url }, ctx)).id, "hook_3");
  for (const answer of [null, {}, "ok"]) {
    const broken = makeCtx({ routes: { "POST /webhooks": () => answer } }).ctx;
    await assert.rejects(createWebhook({ ...register.input, url }, broken), (e: any) => e.code === "source_error");
  }
}

// Een webhook wijzigen kan wel, het adres ervan niet; geen enkele functie behalve het aanmelden neemt een webhookadres aan
{
  const update = toolOf("update_webhook");
  assert.deepEqual(Object.keys(update.params), ["webhookId", "idempotency_key", "name", "eventTypes", "testmode"]);
  // Tailr Core toetst de invoer aan het type: een lijst gebeurtenissen past alleen bij array
  for (const name of ["create_webhook", "update_webhook"]) assert.equal(toolOf(name).params.eventTypes.type, "array", name);
  const takesAddress = [...connector.tools, ...connector.scripts].filter((t: any) => /webhook/.test(t.name) && Object.entries<any>(t.params ?? {}).some(([name, p]) => /url|address/i.test(`${name} ${p.apiName ?? ""}`)));
  assert.deepEqual(takesAddress.map(t => t.name), ["create_webhook"]);
}

// Invoercontrole zoals Tailr Core die doet: het type van de parameter gaat voor dat in schema; een lijst past alleen bij
// array, en de waarden moeten in de toegestane lijst staan. Eén losse waarde telt ook als lijst.
{
  const accepts = (param: any, value: unknown): boolean => {
    const shape = { ...param.schema, type: param.type };
    if (shape.type !== "array") return typeof value === shape.type;
    return (Array.isArray(value) ? value : [value]).every(v => typeof v === shape.items.type && shape.items.enum.includes(v));
  };
  for (const name of ["create_webhook", "update_webhook"]) {
    const param = toolOf(name).params.eventTypes;
    assert.ok(accepts(param, register.input.eventTypes), name);
    assert.ok(accepts(param, ["*"]), name);
    assert.ok(accepts(param, "payment.paid"), name);
    assert.ok(!accepts(param, ["unknown.event"]), name);
  }
}

// Adressen met een token en betaaltokens blijven uit het log bij functies die schrijven
for (const tool of [...connector.tools, ...connector.scripts] as any[]) {
  if (tool.level === "read") continue;
  for (const [name, param] of Object.entries<any>(tool.params ?? {})) {
    if (/^(webhookUrl|cardToken|applePayPaymentToken|googlePayPaymentToken)$/.test(name) || (name === "url" && /webhook/.test(tool.name))) assert.equal(param.secret, true, `${tool.name}.${name}`);
    // Ook binnen een object of lijst, tenzij de hele parameter al geheim is
    if (param.secret) continue;
    const nested = (schema: any, path: string): void => {
      for (const [field, part] of Object.entries<any>(schema?.properties ?? {})) {
        if (/^(webhookUrl|callbackUrl)$/.test(field)) assert.equal(part.secret, true, `${path}.${field}`);
        nested(part, `${path}.${field}`);
      }
      if (schema?.items) nested(schema.items, path);
    };
    nested(param.schema, `${tool.name}.${name}`);
  }
}
