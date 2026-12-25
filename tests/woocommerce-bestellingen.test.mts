// Test van de bestelfuncties van de WooCommerce-connector tegen een nagebootste REST API v3.
// Alle namen, adressen en bedragen zijn verzonnen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { declaredCalls, fails, makeCtx } from "./mock.mts";

const base = new URL("../connectors/woocommerce/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("connector.json", base), "utf8"));
const load = async (name: string) => (await import(new URL(`tools/${name}.ts`, base).href)).default;
const [updateOrder, setFields, setMaker, lineFields, orderFields] = await Promise.all(["update_order", "set_order_fields", "set_order_maker", "get_order_line_fields", "get_order_fields"].map(load));

const EXTRA_FIELDS = JSON.stringify({
  order: [{ key: "_maker", name: "maker", write: true, values: ["Ann", "Bob"] }],
  line: [{ key: "_item_maker", name: "maker", write: true, values: ["Ann", "Bob"] }],
});
const address = { first_name: "Testvoornaam", last_name: "Testachternaam", address_1: "Teststraat 1", postcode: "1234 AB", city: "Teststad", country: "NL" };
const empty = { first_name: "", last_name: "", address_1: "", postcode: "", city: "", country: "" };
const SECRETS = ["Testvoornaam", "Testachternaam", "Teststraat", "1234 AB", "Teststad", "x@example.invalid", "Belt aan"];
const noPii = (value: unknown) => { for (const s of SECRETS) assert.ok(!JSON.stringify(value).includes(s), `leaks ${s}`); };

function shop(shipping: Record<string, string> = address) {
  const order: Record<string, any> = {
    id: 5, number: "5", status: "pending", created_via: "checkout", customer_id: 7, currency: "EUR", prices_include_tax: true,
    total: "121.00", total_tax: "21.00", discount_total: "0.00", shipping_total: "0.00", customer_note: "Belt aan", payment_url: "https://shop.example.invalid/pay",
    billing: { ...address, email: "x@example.invalid" }, shipping,
    meta_data: [{ id: 1, key: "_maker", value: "Bob" }, { id: 2, key: "_billing_extra", value: "Teststraat 1" }],
    line_items: [{ id: 11, name: "Krabpaal", product_id: 12, variation_id: 0, quantity: 1, subtotal: "100.00", subtotal_tax: "21.00", total: "100.00", total_tax: "21.00", taxes: [{ id: 1, total: "21", subtotal: "21" }], meta_data: [{ id: 3, key: "_item_maker", value: "Ann" }] }],
    shipping_lines: [{ id: 21, method_id: "flat_rate", method_title: "PostNL", total: "0.00", total_tax: "0.00", meta_data: [] }],
    coupon_lines: [], tax_lines: [{ id: 31, rate_id: 1, rate_percent: 21, compound: false }],
  };
  const change = (req: any) => ({ ...order, ...req.body, line_items: order.line_items });
  const m = makeCtx({ vars: { EXTRA_FIELDS }, routes: { "GET /orders/5": () => order, "GET /orders": () => [order], "PUT /orders/5": change, "POST /orders/5": change } });
  const calls = declaredCalls(manifest, m.ctx.request);
  const used: string[] = [];
  const seen: unknown[] = [];
  m.ctx.call = async (name: string, args: any) => {
    used.push(name);
    const data = await calls[name]!(args);
    seen.push(data);
    return data;
  };
  return { ...m, calls, used, seen, last: () => m.requests.at(-1) as any };
}

// --- De nieuwe leesfuncties: regels en bedragen, geen klantgegevens en geen eigen velden
let s = shop();
const lines = await s.calls.get_order_lines!({ id: 5 });
noPii(lines);
assert.ok(!JSON.stringify(lines).includes("meta_data"));
assert.equal(lines.line_items[0].subtotal, "100.00");
assert.equal(lines.shipping_country, "NL");
const [row] = await s.calls.list_orders_with_lines!({ status: "processing", per_page: 5 });
assert.deepEqual(s.last().query, { status: "processing", per_page: 5 });
noPii(row);
assert.ok(!JSON.stringify(row).includes("meta_data"));
assert.equal(row.regels[0].total, "100.00");
assert.equal(row.verzending[0].method_id, "flat_rate");

// --- get_order_line_fields: de velden per regel; de waarden op de bestelling zelf niet
let r: any = await lineFields({ order_id: 5 }, s.ctx);
assert.deepEqual(s.used, ["get_order"]);
assert.deepEqual(r.regels, [{ regel_id: 11, product_id: 12, naam: "Krabpaal", aantal: 1, velden: { maker: "Ann" } }]);
assert.equal(r.beschikbare_velden.bestelling[0].naam, "maker");
assert.equal(r.velden, undefined);
assert.match(r.toelichting, /not included/);
noPii(r);
await fails(lineFields({ order_id: 6 }, s.ctx), "not_found");

// --- get_order_fields (apps): ook de velden op de bestelling zelf, zoals voorheen
r = await orderFields({ order_id: 5 }, s.ctx);
assert.deepEqual(r.velden, { maker: "Bob" });

// --- update_order: rekent met get_order_lines en krijgt geen klantgegevens
s = shop();
r = await updateOrder({ order_id: 5, lines: [{ product_id: 12, price: "60.50" }] }, s.ctx);
assert.deepEqual(s.used, ["get_order_lines"]);
noPii(s.seen);
assert.equal(s.last().method, "PUT");
assert.equal(s.last().body.line_items[0].subtotal, "50"); // inclusief 21% btw omgerekend
assert.equal(r.gewijzigd, true);
assert.equal(r.totaal_was, "121.00");
assert.deepEqual(r.velden, { maker: "Bob" });
noPii(r);
// Er is al een verzendadres: het factuuradres wordt niet gekopieerd
s = shop();
await updateOrder({ order_id: 5, billing: { city: "Elders" } }, s.ctx);
assert.deepEqual(s.used, ["get_order_lines", "get_order"]);
assert.deepEqual(s.last().body, { billing: { city: "Elders" } });
// Nog geen verzendadres: wel
s = shop(empty);
r = await updateOrder({ order_id: 5, billing: { city: "Elders", country: "BE" } }, s.ctx);
assert.deepEqual(s.last().body.shipping, { city: "Elders", country: "BE" });
assert.match(r.waarschuwingen.join(" "), /country changed/);
// Niets veranderd: geen verzoek dat schrijft, en geen lege betaallink of velden
s = shop();
r = await updateOrder({ order_id: 5, lines: [{ line_id: 11, quantity: 1 }] }, s.ctx);
assert.equal(r.gewijzigd, false);
assert.ok(!("betaallink" in r) && !("velden" in r));
assert.ok(s.requests.every((q) => q.method === "GET"));
await fails(updateOrder({ order_id: 6, discount_percent: 5 }, s.ctx), "not_found");

// --- set_order_fields en set_order_maker
s = shop();
r = await setFields({ order_id: 5, lines: [{ line_id: 11, fields: { maker: "Bob" } }] }, s.ctx);
assert.deepEqual(s.used, ["get_order_lines"]);
assert.deepEqual(s.last().body, { line_items: [{ id: 11, product_id: 12, meta_data: [{ key: "_item_maker", value: "Bob" }] }] });
await fails(setFields({ order_id: 5, lines: [{ line_id: 99, fields: { maker: "Bob" } }] }, s.ctx), "not_found", /get_order_line_fields/);
s = shop();
await setMaker({ order_id: 5, maker: "Ann" }, s.ctx);
assert.deepEqual(s.used, ["get_order_lines"]);
assert.equal(s.last().method, "POST");
assert.deepEqual(s.last().body, { meta_data: [{ key: "_maker", value: "Ann" }] });
noPii(s.seen);
