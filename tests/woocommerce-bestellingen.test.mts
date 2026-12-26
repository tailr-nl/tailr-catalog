// Test van de bestelfuncties van de WooCommerce-connector tegen een nagebootste REST API v3.
// Alle namen, adressen en bedragen zijn verzonnen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { declaredCalls, fails, makeCtx } from "./mock.mts";

const base = new URL("../connectors/woocommerce/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("connector.json", base), "utf8"));
const load = async (name: string) => (await import(new URL(`tools/${name}.ts`, base).href)).default;
const [updateOrder, setFields, setMaker, lineFields, orderFields, createOrder] = await Promise.all(["update_order", "set_order_fields", "set_order_maker", "get_order_line_fields", "get_order_fields", "create_order"].map(load));

const EXTRA_FIELDS = JSON.stringify({
  order: [{ key: "_maker", name: "maker", write: true, values: ["Ann", "Bob"] }, { key: "_afhaler", name: "afhaler" }],
  line: [{ key: "_item_maker", name: "maker", write: true, values: ["Ann", "Bob"] }, { key: "_afhaler", name: "afhaler" }],
});
const address = { first_name: "Testvoornaam", last_name: "Testachternaam", company: "", address_1: "Teststraat 1", address_2: "", postcode: "1234 AB", city: "Teststad", state: "", country: "NL" };
const empty = { first_name: "", last_name: "", company: "", address_1: "", address_2: "", postcode: "", city: "", state: "", country: "" };
const SECRETS = ["Testvoornaam", "Testachternaam", "Teststraat", "1234 AB", "Teststad", "x@example.invalid", "Belt aan", "Onbekend veld"];
const noPii = (value: unknown) => { for (const s of SECRETS) assert.ok(!JSON.stringify(value).includes(s), `leaks ${s}`); };

function shop(shipping: Record<string, unknown> = address, coupons = false) {
  const order: Record<string, any> = {
    id: 5, number: "5", status: "pending", created_via: "checkout", customer_id: 7, currency: "EUR", prices_include_tax: true,
    total: "121.00", total_tax: "21.00", discount_total: "0.00", shipping_total: "0.00", customer_note: "Belt aan", payment_url: "https://shop.example.invalid/pay",
    billing: { ...address, email: "x@example.invalid" }, shipping,
    meta_data: [{ id: 1, key: "_maker", value: "Bob" }, { id: 4, key: "_afhaler", value: "Testvoornaam" }, { id: 2, key: "_billing_extra", value: "Teststraat 1" }],
    line_items: [{ id: 11, name: "Krabpaal", product_id: 12, variation_id: 0, quantity: 1, subtotal: "100.00", subtotal_tax: "21.00", total: "100.00", total_tax: "21.00", taxes: [{ id: 1, total: "21", subtotal: "21" }], later_field: "Onbekend veld", meta_data: [{ id: 5, key: "_afhaler", value: "Testvoornaam" }, { id: 3, key: "_item_maker", value: "Ann" }] }],
    shipping_lines: [{ id: 21, method_id: "flat_rate", method_title: "PostNL", total: "0.00", total_tax: "0.00", later_field: "Onbekend veld", meta_data: [] }],
    coupon_lines: [{ id: 41, code: "actie10", later_field: "Onbekend veld", meta_data: [] }], tax_lines: [{ id: 31, later_field: "Onbekend veld", rate_id: 1, rate_percent: 21, compound: false }],
  };
  if (!coupons) order.coupon_lines = [];
  // Zoals WooCommerce: een adres wordt per veld bijgewerkt, meta per sleutel, en het antwoord geeft de hele bestelling
  const meta = (now: any[], next: any[] = []) => [...now.filter((m) => !next.some((n) => n.key === m.key)), ...next];
  const change = (req: any) => {
    const { shipping: to, billing, meta_data, line_items, ...rest } = req.body;
    Object.assign(order, rest);
    order.meta_data = meta(order.meta_data, meta_data);
    if (to) order.shipping = { ...order.shipping, ...to };
    if (billing) order.billing = { ...order.billing, ...billing };
    for (const l of line_items ?? []) for (const line of order.line_items) if (line.id === l.id) line.meta_data = meta(line.meta_data, l.meta_data);
    return structuredClone(order);
  };
  const m = makeCtx({ vars: { EXTRA_FIELDS }, routes: { "GET /orders/5": () => order, "GET /orders": () => [order], "PUT /orders/5": change, "POST /orders/5": change, "POST /orders": (req: any) => { Object.assign(order, { status: req.body.status }); return structuredClone(order); } } });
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
let s = shop(address, true);
const lines = await s.calls.get_order_lines!({ id: 5 });
noPii(lines);
assert.ok(!JSON.stringify(lines).includes("meta_data"));
assert.deepEqual([lines.line_id, lines.line_subtotal, lines.line_tax_ids, lines.coupon_codes], [[11], ["100.00"], [[1]], ["actie10"]]);
assert.equal(lines.shipping_country, "NL");
assert.ok(!("customer_id" in lines));
const [row] = await s.calls.list_orders_with_lines!({ status: "processing", per_page: 5 });
assert.deepEqual(s.last().query, { status: "processing", per_page: 5 });
noPii(row);
assert.ok(!JSON.stringify(row).includes("meta_data"));
assert.deepEqual([row.regel_id, row.regel_totaal, row.verzending_methode], [[11], ["100.00"], ["flat_rate"]]);
assert.ok(!JSON.stringify(row).includes("actie10") && !("customer_id" in row));

// --- get_order_line_fields: de velden per regel; de waarden op de bestelling zelf niet
let r: any = await lineFields({ order_id: 5 }, s.ctx);
assert.deepEqual(s.used, ["get_order_line_values"]);
assert.ok(!JSON.stringify(s.seen).includes("Teststraat") && !JSON.stringify(s.seen).includes("x@example.invalid"));
// get_order zelf geeft geen eigen velden meer, ook niet per regel
assert.ok(!JSON.stringify(await s.calls.get_order!({ id: 5 })).includes("meta_data"));
assert.deepEqual(r.regels, [{ regel_id: 11, product_id: 12, naam: "Krabpaal", aantal: 1, velden: { maker: "Ann", afhaler: "Testvoornaam" } }]);
assert.equal(r.beschikbare_velden.bestelling[0].naam, "maker");
assert.equal(r.velden, undefined);
assert.match(r.toelichting, /not included/);
await fails(lineFields({ order_id: 6 }, s.ctx), "not_found");

// --- get_order_fields (apps): ook de velden op de bestelling zelf, zoals voorheen
r = await orderFields({ order_id: 5 }, s.ctx);
assert.deepEqual(r.velden, { maker: "Bob", afhaler: "Testvoornaam" });

// --- update_order: rekent met get_order_lines en krijgt geen klantgegevens
s = shop();
r = await updateOrder({ order_id: 5, lines: [{ product_id: 12, price: "60.50" }] }, s.ctx);
assert.deepEqual(s.used, ["get_order_lines"]);
noPii(s.seen);
assert.equal(s.last().method, "PUT");
assert.equal(s.last().body.line_items[0].subtotal, "50"); // inclusief 21% btw omgerekend
assert.equal(r.gewijzigd, true);
assert.equal(r.totaal_was, "121.00");
assert.ok(!("velden" in r) && !("velden" in r.regels[0]));
noPii(r);

// --- update_order met alleen billing: het factuuradres wordt alleen verzendadres als er zeker nog geen is
const newBilling = { address_1: "Kade 9", city: "Elders", country: "BE" };
const copied = async (shipping: Record<string, unknown>) => {
  s = shop(shipping);
  r = await updateOrder({ order_id: 5, billing: newBilling }, s.ctx);
  assert.deepEqual(s.used, ["get_order_lines"]);
  assert.deepEqual((s.requests[1] as any).body, { billing: newBilling });
  noPii(r);
  const warned = (r.waarschuwingen ?? []).some((w: string) => /not copied/.test(w));
  const again = s.requests.slice(2);
  assert.equal(r.klantgegevens_gezet.includes("shipping.city"), again.length > 0);
  return { bodies: again.map((q) => q.body), warned };
};
const kept = { bodies: [], warned: false }, doubt = { bodies: [], warned: true };
assert.deepEqual(await copied(empty), { bodies: [{ shipping: newBilling }], warned: false });
assert.match(r.waarschuwingen.join(" "), /country changed/);
assert.deepEqual(await copied(address), kept);
assert.deepEqual(await copied({ ...empty, address_1: "Teststraat 1" }), kept);
assert.deepEqual(await copied({ ...empty, country: "NL" }), doubt);
assert.deepEqual(await copied({ ...empty, last_name: "Testachternaam" }), doubt);
const { postcode: _p, city: _c, ...partial } = empty;
assert.deepEqual(await copied(partial), doubt);
// Geeft de gebruiker zelf een verzendadres, dan gaat precies dat mee, in één verzoek
s = shop(empty);
await updateOrder({ order_id: 5, billing: { city: "Elders" }, shipping: { city: "Ergens" } }, s.ctx);
assert.deepEqual(s.requests.slice(1).map((q) => q.body), [{ billing: { city: "Elders" }, shipping: { city: "Ergens" } }]);
// Een kortingscode op de bestelling gaat opnieuw mee
s = shop(address, true);
await updateOrder({ order_id: 5, lines: [{ line_id: 11, quantity: 2 }] }, s.ctx);
assert.deepEqual(s.last().body.coupon_lines, [{ code: "actie10" }]);

// Niets veranderd: geen verzoek dat schrijft, en geen lege betaallink of velden
s = shop();
r = await updateOrder({ order_id: 5, lines: [{ line_id: 11, quantity: 1 }] }, s.ctx);
assert.equal(r.gewijzigd, false);
assert.ok(!("betaallink" in r) && !("velden" in r) && !("klant_id" in r));
assert.ok(s.requests.every((q) => q.method === "GET"));
await fails(updateOrder({ order_id: 6, discount_percent: 5 }, s.ctx), "not_found");

// --- set_order_fields en set_order_maker
s = shop();
r = await setFields({ order_id: 5, lines: [{ line_id: 11, fields: { maker: "Bob" } }] }, s.ctx);
assert.deepEqual(s.used, ["get_order_lines"]);
assert.deepEqual(s.last().body, { line_items: [{ id: 11, product_id: 12, meta_data: [{ key: "_item_maker", value: "Bob" }] }] });
assert.deepEqual(r.regels[0].velden, { maker: "Bob" });
assert.ok(!("velden" in r));
noPii(r);
r = await setFields({ order_id: 5, fields: { maker: "Ann" } }, s.ctx);
assert.deepEqual(r.velden, { maker: "Ann" });
assert.ok(!("velden" in r.regels[0]));
noPii(r);
await fails(setFields({ order_id: 5, lines: [{ line_id: 99, fields: { maker: "Bob" } }] }, s.ctx), "not_found", /get_order_line_fields/);
s = shop();
r = await setMaker({ order_id: 5, maker: "Ann" }, s.ctx);
assert.deepEqual(r.velden, { maker: "Ann" });
noPii(r);
assert.deepEqual(s.used, ["get_order_lines"]);
assert.equal(s.last().method, "POST");
assert.deepEqual(s.last().body, { meta_data: [{ key: "_maker", value: "Ann" }] });
noPii(s.seen);

// --- Geeft get_order_lines een nodig gegeven niet (de beheerder verbergt het), dan wordt er niets geschreven
const without = (field: string, value?: unknown) => {
  const m = shop();
  const lines = m.calls.get_order_lines!;
  m.calls.get_order_lines = async (args: any) => {
    const { [field]: _gone, ...rest } = await lines(args);
    return value === undefined ? rest : { ...rest, [field]: value };
  };
  return m;
};
const refusesUpdate = async (field: string, change: Record<string, unknown>, value?: unknown) => {
  s = without(field, value);
  await fails(updateOrder({ order_id: 5, ...change }, s.ctx), "connection_misconfigured", new RegExp(`no usable ${field} `));
  assert.ok(s.requests.every((q) => q.method === "GET"), `${field}: schrijft toch`);
};
const newPrice = { lines: [{ line_id: 11, price: "60.50" }] }, newQuantity = { lines: [{ line_id: 11, quantity: 3 }] };
for (const field of ["line_id", "line_product_id", "line_variation_id", "line_quantity", "line_subtotal", "line_total", "coupon_codes"]) {
  for (const change of [newPrice, newQuantity, { discount_percent: 10 }, { coupon_code: "" }]) await refusesUpdate(field, change);
}
for (const field of ["prices_include_tax", "line_subtotal_tax", "line_tax_ids", "line_tax_subtotals", "line_tax_totals"]) await refusesUpdate(field, newPrice);
await refusesUpdate("shipping_line_id", { shipping_method: { method_id: "flat_rate" } });
// Niet even lang als de regels, leeg, of een schuilnaam in plaats van een getal
for (const value of [[], [2, 3], [null], [""], ["Klant #K7Q2MX"]]) await refusesUpdate("line_quantity", newPrice, value);
// Alleen als de regels echt veranderen: een opmerking of adres kan nog wel
s = without("line_quantity");
r = await updateOrder({ order_id: 5, customer_note: "Bel aan" }, s.ctx);
assert.equal(r.gewijzigd, true);
// Een leeg btw-bedrag van WooCommerce is gewoon 0
s = without("line_tax_totals", [[""]]);
assert.equal((await updateOrder({ order_id: 5, ...newPrice }, s.ctx)).gewijzigd, true);
// Velden en maker op een regel: zonder variatie zou de regel het hoofdproduct krijgen
for (const field of ["line_id", "line_product_id", "line_variation_id"]) {
  s = without(field);
  await fails(setFields({ order_id: 5, lines: [{ line_id: 11, fields: { maker: "Bob" } }] }, s.ctx), "connection_misconfigured");
  await fails(setMaker({ order_id: 5, maker: "Bob", line_ids: [11] }, s.ctx), "connection_misconfigured");
  assert.ok(s.requests.every((q) => q.method === "GET"));
  // Alleen op de bestelling zelf: daar zijn de regels niet voor nodig
  assert.equal((await setMaker({ order_id: 5, maker: "Bob" }, s.ctx)).gewijzigd, true);
}

// --- create_order: alleen de velden die zijn meegegeven
s = shop();
r = await createOrder({ billing: { city: "Elders" }, lines: [{ product_id: 12, quantity: 1, fields: { maker: "Bob" } }] }, s.ctx);
assert.deepEqual(r.regels[0].velden, { maker: "Bob" });
assert.ok(!("velden" in r));
noPii(r);
s = shop();
r = await createOrder({ billing: { city: "Elders" }, lines: [{ product_id: 12, quantity: 1 }] }, s.ctx);
assert.ok(!("velden" in r) && !("velden" in r.regels[0]));

// Een bestaande klant houdt zijn eigen e-mailadres op de bestelling
const customer = { id: 7, email: "account@example.invalid", first_name: "Testvoornaam", last_name: "Testachternaam", billing: { ...address, email: "x@example.invalid" }, shipping: address };
const forCustomer = (billing?: Record<string, string>) => {
  const m = makeCtx({ vars: {}, routes: { "GET /customers/7": customer, "POST /orders": (req: any) => ({ id: 6, line_items: [], ...req.body }) } });
  return { ...m, run: () => createOrder({ customer_id: 7, lines: [{ product_id: 12, quantity: 1 }], ...(billing ? { billing } : {}) }, m.ctx) };
};
for (const [billing, email] of [[undefined, "x@example.invalid"], [{ city: "Elders" }, "x@example.invalid"], [{ email: "X@example.invalid" }, "X@example.invalid"], [{ email: "account@example.invalid" }, "account@example.invalid"]] as const) {
  const m = forCustomer(billing);
  noPii(await m.run());
  assert.equal((m.requests.at(-1) as any).body.billing.email, email);
}
{
  const m = forCustomer({ email: "ander@example.invalid" });
  await fails(m.run(), "invalid_input", /billing\.email/);
  assert.ok(m.requests.every((q) => q.method === "GET"));
}

// --- Maatwerkaanvragen: de AI ziet ze zonder de vrije tekst, apps houden alle velden
{
  const row = { id: 3, datum: "2026-12-01", status: "publish", basis: "Model A", plaatsing: "binnen", levering: "ophalen", afmetingen: { lengte: 50, breedte: 40, hoogte: 120 }, katten: 2, gewicht_kg: 6, wensen: "Testvoornaam wil een mand", naam: "Testachternaam", bestanden: 1, mail_verstuurd: true, beheer_url: "https://shop.example.invalid/beheer/3", herkomst: { type: "organic", bron: "google", medium: "organic" } };
  const answer = { aanvragen: [row, { ...row, id: 2, herkomst: null }], totaal: 2, paginas: 1 };
  const m = makeCtx({ routes: { "GET /kph/maatwerk": answer } });
  const overview = await declaredCalls(manifest, m.ctx.request).list_custom_requests_overview!({ status: "publish", page: 1, per_page: 20 });
  noPii(overview);
  assert.deepEqual([overview.id, overview.model, overview.hoogte_cm, overview.totaal, overview.paginas], [[3, 2], ["Model A", "Model A"], [120, 120], 2, 1]);
  assert.equal(overview.herkomst_bron.length, 2);
  const forApps = await (await load("list_custom_requests"))({}, m.ctx);
  assert.equal(forApps.aanvragen[0].wensen, row.wensen);
  const fn = (name: string) => [...manifest.tools, ...manifest.scripts].find((t: any) => t.name === name);
  assert.equal(fn("list_custom_requests").audience, "api");
  assert.ok(!fn("list_custom_requests_overview").audience);
}

// --- Een notitie is gewone tekst
{
  const { schema } = manifest.tools.find((t: any) => t.name === "add_order_note").params.note;
  const plain = new RegExp(schema.pattern, "u");
  for (const ok of ["", "Regel 1\nRegel 2 & meer", "50 < 60 cm, <3", "https://shop.example.invalid/volg?a=1&b=2"]) assert.ok(plain.test(ok), ok);
  for (const no of ["<b>x</b>", "Hallo\n<a href='https://a.example'>klik</a>", "<img src=x", "</p>", "<!-- x -->", "<?x"]) assert.ok(!plain.test(no), no);
  assert.equal(schema.maxLength, 2000);
}
