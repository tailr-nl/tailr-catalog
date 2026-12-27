// Wat een connector belooft over bevestigen, webhooks en wat er terugkomt: vastgelegd, zodat het niet stil verdwijnt.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { htmlProblem } from "../connectors/woocommerce/tools/lib/html.ts";
import { fails, makeCtx } from "./mock.mts";

const read = (file: string) => JSON.parse(readFileSync(new URL(`../connectors/${file}`, import.meta.url), "utf8"));
const functions = (file: string): Record<string, any> => {
  const m = read(file);
  return Object.fromEntries([...(m.tools ?? []), ...(m.scripts ?? [])].map((t: any) => [t.name, t]));
};
const files = { github: "github.json", matomo: "matomo.json", exact: "exact-online/connector.json", mollie: "mollie/connector.json", woo: "woocommerce/connector.json", bol: "bol/connector.json", myparcel: "myparcel/connector.json" };
const all = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, functions(f)]));

// Dit doet de AI niet zonder bevestiging in Tailr Core
const CONFIRM: Record<string, string[]> = {
  github: ["put_file", "create_issue", "update_issue", "comment_on_issue"],
  exact: ["add_document_note", "process_sales_invoice", "process_sales_credit_note"],
  mollie: ["create_payment", "create_capture", "create_sales_invoice", "update_sales_invoice", "update_payment", "update_payment_link", "create_mandate", "match_unmatched_credit_transfer", "update_profile", "update_customer", "enable_method", "enable_method_issuer"],
  woo: ["create_order", "update_order", "update_order_status", "set_order_fields", "set_order_maker", "set_dispatch_date", "add_order_note", "publish_post", "set_store_lead_time", "set_store_shipping_matrix"],
};
for (const [connector, names] of Object.entries(CONFIRM)) for (const name of names) assert.equal(all[connector]![name].confirmationRequired, "ai", `${connector}: ${name}`);

// Een webhook stuurt berichten naar een adres: alleen beheer, bevestigd, en niet voor de AI
for (const [connector, name] of [["mollie", "create_webhook"], ["mollie", "update_webhook"], ["bol", "create_subscription"], ["myparcel", "create_subscription"]] as const) {
  const t = all[connector]![name];
  assert.deepEqual([t.level, t.audience, t.confirmationRequired], ["admin", "api", true], `${connector}: ${name}`);
}
for (const name of ["list_terminal_pairing_codes", "get_terminal_pairing_code", "request_terminal_pairing_code"]) {
  const t = all.mollie![name];
  assert.deepEqual([t.level, t.audience, t.confirmationRequired], ["admin", "api", true], name);
}

// Schrijven geeft niet terug wat er al over een persoon stond
for (const name of ["update_payment", "cancel_payment"]) for (const field of ["details.consumerName", "details.consumerAccount", "details.cardHolder", "billingAddress", "shippingAddress"]) assert.ok(all.mollie![name].transform.exclude.includes(field), `${name}: ${field}`);
assert.ok(["name", "email"].every((f) => all.mollie!.update_customer.transform.exclude.includes(f)));
assert.ok(!("details.remainderDetails" in all.mollie!.get_payment.privacy.sensitivity));

const leftOut = (name: string, ...fields: string[]) => { for (const f of fields) assert.ok(all.mollie![name].transform.exclude.includes(f), `${name}: ${f}`); };
for (const name of ["create_payment_link", "update_payment_link"]) leftOut(name, "billingAddress", "shippingAddress");
leftOut("cancel_draft_transfer", "creditor.fullName", "creditor.account", "_links");
for (const name of ["create_sales_invoice", "update_sales_invoice"]) leftOut(name, "_links.pdfLink", "_links.invoicePayment");
const invoice = all.mollie!.get_sales_invoice.privacy.sensitivity;
assert.deepEqual([invoice._links, invoice["_links.self"], invoice["_links.pdfLink"], invoice["_links.invoicePayment"]], [undefined, "none", "personal", "personal"]);

// Een checkoutsessie is voor een app: die krijgt het token bij het aanmaken, daarna komt het niet meer terug
assert.equal(all.mollie!.create_checkout_session.audience, "api");
assert.ok(!all.mollie!.create_checkout_session.transform.exclude.includes("clientAccessToken"));
leftOut("create_checkout_session", "shipping.callbackUrl");
leftOut("get_checkout_session", "shipping.callbackUrl", "clientAccessToken");

// Eigen metadata: niet in lijsten, en per stuk gemarkeerd (een app leest het gewoon)
for (const [kind, names] of Object.entries({
  refunds: ["list_refunds", "list_payment_refunds", "list_settlement_refunds"],
  captures: ["list_payment_captures", "list_settlement_captures"],
  chargebacks: ["list_chargebacks", "list_payment_chargebacks", "list_settlement_chargebacks"],
})) for (const name of names) leftOut(name, `_embedded.${kind}._embedded.payment.metadata`, ...(kind === "chargebacks" ? [] : [`_embedded.${kind}.metadata`]));
for (const [name, lookup, ...fields] of [
  ["get_payment_refund", "refundId", "metadata", "_embedded.payment.metadata"],
  ["get_capture", "captureId", "metadata", "_embedded.payment.metadata"],
  ["get_payment_chargeback", "chargebackId", "_embedded.payment.metadata"],
  ["get_checkout_session", "sessionId", "metadata"],
  ["get_sales_invoice", "salesInvoiceId", "metadata"],
  ["get_payment", "paymentId", "metadata", "_embedded.refunds.metadata", "_embedded.captures.metadata"],
] as const) {
  const { privacy } = all.mollie![name];
  assert.deepEqual(privacy.lookup, [lookup], name);
  for (const field of fields) assert.equal(privacy.sensitivity[field], "personal", `${name}: ${field}`);
  // Een ruimer pad ernaast zou nieuwe velden ongemerkt doorlaten
  for (const parent of ["_embedded", "_embedded.payment", "_embedded.refunds", "_embedded.captures", "_embedded.chargebacks"]) assert.ok(!(parent in privacy.sensitivity), `${name}: ${parent}`);
}

// Bij een klant afschrijven vraagt altijd bevestiging, ook voor een app
assert.equal(all.mollie!.create_customer_payment.confirmationRequired, true);

const allowed = (t: any, param: string, value: string) => new RegExp(t.params[param].schema.pattern, "u").test(value);
// Matomo: filteren op kenmerken, niet op een persoon; ook niet als tweede voorwaarde of gecodeerd
for (const t of Object.values(all.matomo!)) if (t.params?.segment) {
  for (const ok of ["deviceType==smartphone", "referrerType==search;countryCode==nl", "pageUrl=@/kat,pageUrl=^https://shop.example/a%20b", "visitDuration>=60"]) assert.ok(allowed(t, "segment", ok), `${t.name}: ${ok}`);
  for (const no of ["visitIp==192.0.2.1", "userId==5", "visitorId==ab", "city==Teststad", "dimension1==x", "countryCode==nl;visitIp==192.0.2.1", "countryCode==nl%3BvisitIp==192.0.2.1", "countryCode==nl%253BvisitIp==1", "deviceType==a\nuserId==1;userId==2"]) assert.ok(!allowed(t, "segment", no), `${t.name}: ${no}`);
}
// GitHub: commits filteren op gebruikersnaam, niet op e-mailadres
for (const param of ["author", "committer"]) {
  for (const ok of ["octocat", "some-user_corp", "dependabot[bot]"]) assert.ok(allowed(all.github!.list_commits, param, ok), `${param}: ${ok}`);
  for (const no of ["jan@example.com", "jan%40example.com", "a b", "", "octocat\njan@example.com"]) assert.ok(!allowed(all.github!.list_commits, param, no), `${param}: ${no}`);
}
// Exact: alleen het eigen domein
const host = new RegExp(read(files.exact).vars.find((v: any) => v.name === "EXACT_HOST").pattern);
assert.ok(host.test("start.exactonline.nl") && host.test("start.exactonline.co.uk"));
assert.ok(!host.test("start.exactonline.nl.example.com") && !host.test("example.com"));

// HTML in berichten: gewone opmaak mag, de rest niet
for (const ok of ["", "Tekst zonder opmaak & meer", '<!-- wp:image {"id":5} -->\n<figure class="wp-block-image size-large"><img src="https://shop.example/a.jpg?x=1&amp;y=2" alt="Kat" width="600"/></figure>\n<!-- /wp:image -->', '<h2 id="kop">Kop</h2><p style="text-align:center">Zie <a href="/krabpalen/" target="_blank" rel="noopener">hier</a>.<br></p>', '<a href="mailto:info@shop.example">Mail</a>', '<table><tbody><tr><td colspan="2">1 &lt; 2</td></tr></tbody></table>', '<img src="a.jpg" srcset="https://shop.example/a.jpg 1x, https://shop.example/b.jpg 2x">'])
  assert.equal(htmlProblem(ok), undefined, ok);
for (const no of ["<script>1</script>", "<iframe src='https://a.example'></iframe>", "<form></form>", '<img src="a.jpg" onerror="x()">', "<img src=a.jpg onerror=x>", '<a href="javascript:x">a</a>', '<a href=" JaVaScRiPt:x">a</a>', '<a href="java&#115;cript:x">a</a>', '<a href="javascript&colon;x">a</a>', '<a href="java\tscript:x">a</a>', '<a href="data:text/html,x">a</a>', "<svg><a></a></svg>", "<style>p{}</style>", '<p style="background:url(https://a.example)">a</p>', '<p style="position:fixed">a</p>', "<p title='a>b' onclick='x'>", "<!--><script>1</script>-->", "a < b", "<p"])
  assert.ok(htmlProblem(no), no);
const started = Date.now();
htmlProblem(`<p ${"a ".repeat(100_000)}`);
htmlProblem(`<p>${" ".repeat(100_000)}</p>`.repeat(2));
assert.ok(Date.now() - started < 1000, "checking long HTML is slow");

// Platte tekst blijft platte tekst, en weghalen kan niet via een status
const tool = async (name: string) => (await import(new URL(`../connectors/woocommerce/tools/${name}.ts`, import.meta.url).href)).default;
const product = { id: 5, type: "simple", status: "publish", name: "Krabpaal", meta_data: [] };
const shop = () => makeCtx({ vars: {}, routes: { "GET /products/5": () => product, "POST /products/5": () => product, "PUT /products/5": () => product } });
for (const [name, args] of [
  ["update_product_content", { product_id: 5, id: 5, subtitle: "<b>x</b>" }],
  ["update_product_details", { product_id: 5, id: 5, specs: { note: "<img src=x>" } }],
  ["catalogus_update", { id: 5, fields: { status: "trash" } }],
] as const) {
  const m = shop();
  await fails((await tool(name))(args, m.ctx), "invalid_input");
  assert.ok(m.requests.every((q: any) => q.method === "GET"), `${name} wrote something`);
}
