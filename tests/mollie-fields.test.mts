// Welke velden de lijsten en losse functies van Mollie doorgeven, nagespeeld op volledige antwoorden met verzonnen gegevens.
import assert from "node:assert/strict";
import connector from "../connectors/mollie/connector.json" with { type: "json" };
import listPayments from "../connectors/mollie/tools/list_payments.ts";
import listSalesInvoices from "../connectors/mollie/tools/list_sales_invoices.ts";
import { fails, makeCtx } from "./mock.mts";

const tools: Record<string, any> = Object.fromEntries(connector.tools.map((t) => [t.name, t]));
const PRIVATE = "Voorbeeldnaam";

/** Zoals transform.exclude in Tailr Core: een pad loopt ook door lijsten. */
function leaveOut(value: any, parts: string[]): void {
  if (Array.isArray(value)) return value.forEach((v) => leaveOut(v, parts));
  if (!value || typeof value !== "object") return;
  if (parts.length === 1) delete value[parts[0]!];
  else leaveOut(value[parts[0]!], parts.slice(1));
}
function answer(name: string, response: unknown): any {
  const copy = structuredClone(response);
  for (const path of tools[name].transform.exclude) leaveOut(copy, path.split("."));
  return copy;
}
const clean = (name: string, response: unknown): any => {
  const out = answer(name, response);
  assert.ok(!JSON.stringify(out).includes(PRIVATE), `${name}: ${JSON.stringify(out)}`);
  return out;
};
const list = (key: string, item: unknown) => ({ count: 1, _embedded: { [key]: [item] }, _links: { next: null } });
const metadata = { note: PRIVATE };

// Vrije velden: niet in lijsten, en niet terug bij wijzigen of annuleren
for (const name of ["list_settlement_payments", "list_payment_link_payments", "list_customer_payments", "list_subscription_payments"]) {
  assert.equal(clean(name, list("payments", { id: "tr_1", description: "Order 1", metadata }))._embedded.payments[0].description, "Order 1");
}
for (const name of ["list_subscriptions", "list_all_subscriptions"]) clean(name, list("subscriptions", { id: "sub_1", metadata }));
for (const name of ["update_payment", "cancel_payment", "update_subscription", "cancel_subscription", "update_sales_invoice"]) {
  assert.equal(clean(name, { id: "x_1", status: "open", metadata }).status, "open");
}
const side = { type: "organization", id: "org_1", description: PRIVATE };
clean("list_connect_balance_transfers", list("connect_balance_transfers", { id: "cbtr_1", description: PRIVATE, metadata, source: side, destination: side }));
clean("list_business_account_transactions", list("transactions", { id: "batr_1", description: PRIVATE }));
clean("list_draft_transfers", list("draft_transfers", { id: "dt_1", description: PRIVATE }));
clean("cancel_draft_transfer", { id: "dt_1", description: PRIVATE });
assert.deepEqual(
  clean("list_unmatched_credit_transfers", list("unmatched-credit-transfers", { id: "uct_1", remittanceInformation: { unstructured: PRIVATE, references: { creditorReference: "RF1" } } }))._embedded["unmatched-credit-transfers"][0].remittanceInformation,
  { references: { creditorReference: "RF1" } },
);
clean("get_webhook_event", { id: "event_1", _embedded: { entity: { id: "invoice_1", memo: PRIVATE, metadata, description: PRIVATE, source: side, destination: side, remittanceInformation: { unstructured: PRIVATE } } } });

// Aangesloten organisaties: naam en status wel, contactgegevens niet
const organization = { id: "org_1", name: "Winkel", email: PRIVATE, address: { city: PRIVATE }, registrationNumber: PRIVATE, vatNumber: PRIVATE };
assert.deepEqual(clean("list_clients", list("clients", { id: "org_1", _embedded: { organization } }))._embedded.clients[0]._embedded.organization, { id: "org_1", name: "Winkel" });

// De rest van een deels met een cadeaukaart betaalde betaling: nergens waar ook de betaler ontbreekt
const paid = { id: "tr_1", details: { remainderMethod: "ideal", remainderDetails: { consumerName: PRIVATE } } };
for (const name of ["list_settlement_payments", "list_payment_link_payments", "list_customer_payments", "list_subscription_payments"]) {
  assert.deepEqual(clean(name, list("payments", paid))._embedded.payments[0], { id: "tr_1", details: { remainderMethod: "ideal" } });
}
for (const [kind, names] of Object.entries({
  refunds: ["list_refunds", "list_payment_refunds", "list_settlement_refunds"],
  captures: ["list_payment_captures", "list_settlement_captures"],
  chargebacks: ["list_chargebacks", "list_payment_chargebacks", "list_settlement_chargebacks"],
})) for (const name of names) clean(name, list(kind, { id: "x_1", _embedded: { payment: paid } }));
for (const name of ["get_payment_refund", "get_capture", "get_payment_chargeback"]) clean(name, { id: "x_1", _embedded: { payment: paid } });
clean("get_webhook_event", { id: "event_1", _embedded: { entity: paid } });
// Ook wat binnen het object van een gebeurtenis is ingesloten: de betaling, en metadata van captures en terugbetalingen
const payer = { ...paid, description: PRIVATE, metadata, billingAddress: { givenName: PRIVATE }, details: { consumerName: PRIVATE } };
assert.deepEqual(clean("get_webhook_event", { id: "event_1", _embedded: { entity: { id: "re_1", paymentId: "tr_1", _embedded: { payment: payer } } } })._embedded.entity, { id: "re_1", paymentId: "tr_1", _embedded: {} });
assert.deepEqual(
  clean("get_webhook_event", { id: "event_1", _embedded: { entity: { id: "tr_1", _embedded: { refunds: [{ id: "re_1", description: PRIVATE, metadata }], captures: [{ id: "cpt_1", description: PRIVATE, metadata }] } } } })._embedded.entity._embedded,
  { refunds: [{ id: "re_1" }], captures: [{ id: "cpt_1" }] },
);
{
  const { ctx } = makeCtx({ routes: { "GET /payments": list("payments", { ...paid, mode: "live" }) } });
  assert.deepEqual((await listPayments({}, ctx))._embedded.payments[0].details, { remainderMethod: "ideal" });
}
for (const field of ["consumerName", "cardHolder"]) assert.equal(tools.get_payment.privacy.sensitivity[`details.remainderDetails.${field}`], "personal");
for (const field of ["consumerAccount", "cardNumber"]) assert.equal(tools.get_payment.privacy.sensitivity[`details.remainderDetails.${field}`], "financial");

// Per stuk: gemarkeerd, zonder ruimer pad ernaast
for (const [name, lookup, ...fields] of [
  ["get_transfer", "businessAccountsTransferId", "description", "metadata"],
  ["get_draft_transfer", "draftTransferId", "description"],
  ["get_business_account_transaction", "transactionId", "description"],
  ["get_unmatched_credit_transfer", "unmatchedCreditTransferId", "remittanceInformation.unstructured"],
  ["get_subscription", "subscriptionId", "metadata"],
  ["get_connect_balance_transfer", "balanceTransferId", "description", "metadata", "source.description", "destination.description"],
  ["get_organization", "organizationId", "email", "address.streetAndNumber", "address.postalCode", "address.city", "registrationNumber", "vatNumber"],
  ["get_client", "organizationId", ...["email", "address.streetAndNumber", "address.postalCode", "address.city", "registrationNumber", "vatNumber"].map((f) => `_embedded.organization.${f}`)],
] as const) {
  const { privacy } = tools[name];
  assert.deepEqual(privacy?.lookup, [lookup], name);
  for (const field of fields) {
    assert.equal(privacy.sensitivity[field], "personal", `${name}: ${field}`);
    const parts = field.split(".");
    for (let i = 1; i < parts.length; i++) assert.ok(!(parts.slice(0, i).join(".") in privacy.sensitivity), `${name}: ${field}`);
  }
}

// Niet in het Log: de pincode, en adressen binnen de invoer van een checkoutsessie
for (const name of ["create_payment", "create_customer_payment"]) assert.equal(tools[name].params.voucherPin.secret, true, name);
assert.equal(tools.create_checkout_session.params.payment.secret, true);
const { privacy, params } = tools.create_checkout_session;
// Alleen dit veld; andere velden blijven toegestaan, en geen veld wordt verplicht
assert.deepEqual(params.shipping.schema, { properties: { callbackUrl: { type: "string", secret: true } } });
assert.equal(params.shipping.secret, undefined);
assert.ok(privacy.lookup.length > 0 && privacy.lookup.every((p: string) => params[p].required));
assert.ok("clientAccessToken" in privacy.sensitivity);

// Betalingen: van metadata blijft alleen het ordernummer over, in de vorm waarin Mollie het gaf
for (const [given, expected] of [
  [{ bestelling: 10434 }, { bestelling: 10434 }],
  [{ order_id: "10434", note: PRIVATE, email: "a@example.com" }, { order_id: "10434" }],
  ['{"order":"A-10434","note":"x"}', '{"order":"A-10434"}'],
  [{ reference: "naam@example.com" }, undefined],
  [{ reference: PRIVATE }, undefined],
  [{ order: { id: 1 } }, undefined],
  [PRIVATE, undefined],
  [[1], undefined],
  [null, undefined],
] as const) {
  const { ctx } = makeCtx({ routes: { "GET /payments": list("payments", { id: "tr_1", mode: "live", metadata: given }) } });
  const payment = (await listPayments({}, ctx))._embedded.payments[0];
  assert.deepEqual(payment, { id: "tr_1", mode: "live", ...(expected === undefined ? {} : { metadata: expected }) });
}

// Verkoopfacturen: een vaste set velden, dus een onbekend veld komt niet mee
{
  const kept = { id: "invoice_1", invoiceNumber: "2026-1", status: "paid", totalAmount: { currency: "EUR", value: "10.00" }, paidAt: "2026-12-01T10:00:00+00:00" };
  const next = { href: "https://api.mollie.com/v2/sales-invoices?from=invoice_2" };
  const page = { count: 1, extra: PRIVATE, _embedded: { invoices: [{ ...kept, recipient: { givenName: PRIVATE }, memo: PRIVATE, metadata, lines: [{ description: PRIVATE }], later: PRIVATE, _links: {} }] }, _links: { next, documentation: {} } };
  const { ctx, requests } = makeCtx({ routes: { "GET /sales-invoices": page } });
  assert.deepEqual(await listSalesInvoices({ from: "invoice_1", limit: 5, testmode: true }, ctx), { count: 1, _embedded: { invoices: [kept] }, _links: { next } });
  assert.deepEqual(requests[0].query, { from: "invoice_1", limit: 5, testmode: "true" });
  await fails(listSalesInvoices({ testmode: "true" }, ctx), "invalid_input");
  await fails(listSalesInvoices({}, makeCtx({ routes: { "GET /sales-invoices": {} } }).ctx), "source_error");
  assert.ok(!("list_sales_invoices" in tools));
}
