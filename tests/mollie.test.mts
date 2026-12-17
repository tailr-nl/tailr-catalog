import assert from "node:assert/strict";
import connector from "../connectors/mollie/connector.json" with { type: "json" };

// Controleer ook betalingen die in een ander antwoord zijn opgenomen.
for (const tool of connector.tools) {
  const paths = tool.transform?.exclude ?? [];
  const expected = paths
    .filter(path => path.endsWith(".details.consumerName") && path.includes("payment"))
    .map(path => path.replace(/details\.consumerName$/, "webhookUrl"));
  if (["get_payment", "create_payment", "update_payment", "cancel_payment", "create_customer_payment"].includes(tool.name)) {
    expected.push("webhookUrl");
  }
  for (const path of expected) {
    assert.ok(paths.includes(path), tool.name + " mist " + path);
    assert.equal(tool.transform?.onError, "fail");
  }
}

import listPayments from "../connectors/mollie/tools/list_payments.ts";
import findPayments from "../connectors/mollie/tools/find_payments.ts";
import { makeCtx, fails } from "./mock.mts";

assert.deepEqual(connector.scripts.find(s => s.name === "find_payments")?.uses, ["list_payments"]);
const payment = (mode?: string) => ({
  id: "tr_1", mode, description: "Order 123", webhookUrl: "https://example.invalid/?key=fake",
  details: { consumerName: "Example", consumerAccount: "fake", cardHolder: "Example", cardNumber: "fake",
    cardFingerprint: "fake", paypalPayerId: "fake", shippingAddress: {} },
  billingAddress: {}, shippingAddress: {}, _links: {},
});
const page = (...modes: (string | undefined)[]) => ({ _embedded: { payments: modes.map(payment) } });
for (const modes of [["live"], ["test", "live"], [undefined]]) {
  const { ctx } = makeCtx({ routes: { "GET /payments": page(...modes) } });
  await fails(listPayments({ testmode: true }, ctx), "source_error", /mode mismatch/);
}
for (const args of [{}, { testmode: false }]) {
  const { ctx, requests } = makeCtx({ routes: { "GET /payments": page("live") } });
  assert.equal((await listPayments(args, ctx))._embedded.payments[0].mode, "live");
  assert.deepEqual(requests[0].query, {});
  await fails(listPayments({ testmode: "true" }, ctx), "invalid_input");
  assert.equal(requests.length, 1);
}
{
  const { ctx } = makeCtx({ routes: { "GET /payments": page("test") } });
  await fails(listPayments({}, ctx), "source_error", /mode mismatch/);
  const result = await listPayments({ testmode: true }, ctx);
  assert.deepEqual(result._embedded.payments, [{ id: "tr_1", mode: "test", description: "Order 123", details: {} }]);
}
{
  const { ctx, requests } = makeCtx({
    vars: { PROFILE_ID: "pfl_example" },
    routes: { "GET /payments": ({ query }: any) => query.from ? page() : {
      ...page("test"), _links: { next: { href: "https://api.mollie.com/v2/payments?from=tr_2" } },
    } },
  });
  const search = makeCtx({ routes: {}, calls: { list_payments: args => listPayments(args, ctx) } });
  const result = await findPayments({ order: "123", testmode: true }, search.ctx);
  assert.equal(result.payments.length, 1);
  assert.equal(result.complete, true);
  const query = { limit: 100, testmode: "true", profileId: "pfl_example" };
  assert.deepEqual(requests.map(r => r.query), [query, { ...query, from: "tr_2" }]);
}
