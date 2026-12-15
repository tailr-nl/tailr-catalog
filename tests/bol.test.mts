// Test van de bol-connector tegen een nagebootste Retailer API (v10) en Offer API (v11).
// bol heeft geen sandbox; de antwoorden volgen de vorm uit de specificaties en de demo-omgeving.
// Alle namen, ids en bedragen zijn verzonnen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fails, makeCtx } from "./mock.mts";

const base = new URL("../connectors/bol/", import.meta.url);
const tools = new URL("tools/", base).href;
const listOffers = (await import(tools + "list_offers.ts")).default;
const getOffer = (await import(tools + "get_offer.ts")).default;
const getReasons = (await import(tools + "get_not_for_sale_reasons.ts")).default;
const listOrders = (await import(tools + "list_orders.ts")).default;
const listInvoices = (await import(tools + "list_invoices.ts")).default;
const getInvoice = (await import(tools + "get_invoice.ts")).default;
const getSpec = (await import(tools + "get_invoice_specification.ts")).default;

const V10 = "application/vnd.retailer.v10+json";
const V11 = "application/vnd.retailer.v11+json";
const OFFER_A = "6ff736b5-cdd0-4150-8c67-78269ee986f5";
const OFFER_B = "0b9c6a5e-2a3f-4a8e-9a1d-3e5f7c9b1a20";

function offer(id: string, ean: string, nlForSale: boolean) {
  return {
    offerId: id,
    ean,
    reference: `KP-${ean.slice(-3)}`,
    lastModifiedDateTime: "2026-12-10T09:00:00Z",
    onHoldByRetailer: false,
    economicOperatorId: "eo-123",
    stock: { amount: 4, correctedStock: 3, managedByRetailer: false },
    countryAvailabilities: [{ countryCode: "NL", forSale: nlForSale }, { countryCode: "BE", forSale: true }],
    condition: { category: "NEW" },
    product: { bolProductId: "9300000012345678" },
    pricing: { bundlePrices: [{ quantity: 1, unitPrice: 89.95 }, { quantity: 2, unitPrice: 84.95 }] },
    fulfilment: { method: "FBR", schedule: "BOL_DELIVERY_PROMISE", deliveryPromise: { minimumDaysToCustomer: 1, maximumDaysToCustomer: 3, ultimateOrderTime: "15:00" } },
  };
}

const reasons = {
  offerId: OFFER_B,
  countries: [{ countryCode: "NL", reasons: [{ category: "CONTENT", code: "1000-2", description: "Missing attributes", missingAttributes: [{ name: "Colour" }] }] }],
};

// Een bestelling zoals bol hem geeft, met klantgegevens die niet in de lijst mogen komen.
function order(id: string, latest: string) {
  return {
    orderId: id,
    pickupPoint: false,
    orderPlacedDateTime: "2026-12-13T10:00:00+01:00",
    shipmentDetails: { firstName: "Testvoornaam", surname: "Testachternaam", streetName: "Teststraat", houseNumber: "1", zipCode: "1234 AB", city: "Teststad", countryCode: "NL", email: "x@example.invalid" },
    billingDetails: { firstName: "Testvoornaam", surname: "Testachternaam", email: "x@example.invalid", countryCode: "NL" },
    orderItems: [
      {
        orderItemId: `${id}-1`,
        cancellationRequest: false,
        fulfilment: { method: "FBR", distributionParty: "RETAILER", latestDeliveryDate: latest, expiryDate: "2026-12-20", timeFrameType: "REGULAR" },
        offer: { offerId: OFFER_A, reference: "KP-001" },
        product: { ean: "8712345678906", title: "Krabpaal Eik" },
        quantity: 1,
        quantityShipped: 0,
        quantityCancelled: 0,
        unitPrice: 89.95,
        totalPrice: 89.95,
        commission: 13.5,
      },
    ],
  };
}
const orderList = {
  orders: [
    { orderId: "A100", orderPlacedDateTime: "2026-12-13T10:00:00+01:00", orderItems: [{ orderItemId: "A100-1", ean: "8712345678906", fulfilmentMethod: "FBR", fulfilmentStatus: "OPEN", quantity: 1, quantityShipped: 0, quantityCancelled: 0, cancellationRequest: false, latestChangedDateTime: "2026-12-13T10:00:00+01:00" }] },
    { orderId: "A200", orderPlacedDateTime: "2026-12-12T10:00:00+01:00", orderItems: [{ orderItemId: "A200-1", ean: "8712345678906", fulfilmentMethod: "FBR", fulfilmentStatus: "OPEN", quantity: 1, quantityShipped: 0, quantityCancelled: 0, cancellationRequest: true, latestChangedDateTime: "2026-12-12T10:00:00+01:00" }] },
  ],
};

const tax = (v: number) => ({ TaxAmount: { currencyID: "EUR", value: v } });
const invoice = {
  ID: { value: "4500022543921" },
  IssueDate: { value: 1764543600 },
  InvoiceTypeCode: { listID: "UNCL1001", value: "380" },
  DocumentCurrencyCode: { value: "EUR" },
  AccountingCustomerParty: { Party: { PartyName: [{ Name: { value: "Testwinkel" } }], PostalAddress: { StreetName: { value: "Teststraat" } } } },
  LegalMonetaryTotal: {
    LineExtensionAmount: { currencyID: "EUR", value: -76.45 },
    TaxExclusiveAmount: { currencyID: "EUR", value: -76.45 },
    TaxInclusiveAmount: { currencyID: "EUR", value: -73.6 },
    PayableAmount: { currencyID: "EUR", value: -73.6 },
  },
  TaxTotal: [tax(2.85)],
  InvoiceLine: [
    { ID: { value: "4500022543921#TURNOVER" }, InvoicedQuantity: { value: 1.0 }, Item: { Name: { value: "TURNOVER" }, Description: [{ value: "Verkoopprijs artikel(en)" }], ClassifiedTaxCategory: [{ Percent: { value: 0.0 } }] }, LineExtensionAmount: { currencyID: "EUR", value: -89.95 }, TaxTotal: [tax(0)] },
    { ID: { value: "4500022543921#COMMISSION" }, InvoicedQuantity: { value: 1.0 }, Item: { Name: { value: "COMMISSION" }, Description: [{ value: "Bemiddelingsbijdrage" }], ClassifiedTaxCategory: [{ Percent: { value: 21.0 } }] }, LineExtensionAmount: { currencyID: "EUR", value: 13.5 }, TaxTotal: [tax(2.85)] },
  ],
  period: "2026-11-01T00:00:00+01:00/2026-11-30T00:00:00+01:00",
};
const prop = (name: string, value: string) => ({ Name: { value: name }, Value: { value } });
function tx(order: string, type: string, amount: number, vat: number, extra: any[] = []) {
  return {
    id: `${order}#${type}`,
    invoiceLineRef: `4500022543921#${type}`,
    invoicedQuantity: { value: 1.0 },
    item: { AdditionalItemProperty: [prop("OrderId", order), prop("EAN", "8712345678906"), ...extra], Description: [{ value: type.toLowerCase() }], Name: { value: type }, ClassifiedTaxCategory: [{ Percent: { value: vat ? 21.0 : 0.0 } }] },
    lineExtensionAmount: { currencyID: "EUR", value: amount },
    taxTotal: { TaxAmount: { currencyID: "EUR", value: vat } },
  };
}
const spec = {
  invoiceSpecification: [
    tx("A100", "TURNOVER", -89.95, 0),
    tx("A100", "COMMISSION", 11.157025, 2.342975),
    tx("A200", "TURNOVER", -40, 0),
    tx("A200", "COMMISSION", 5, 1.05, [prop("Bestelnummer", "A200"), prop("Toelichting", "correctie")]),
  ],
};

const rateLimited = { __status: 429, message: "Too Many Requests", body: { title: "Too Many Requests", status: 429 } };

const routes: Record<string, any> = {
  "GET /retailer/offers": (r: any) =>
    r.query?.cursor === "C2" ? { offers: [offer(OFFER_B, "8712345678913", false)], page: { pageSize: 50, nextCursor: null } } : { offers: [offer(OFFER_A, "8712345678906", true)], page: { pageSize: 1, nextCursor: "C2" } },
  [`GET /retailer/offers/${OFFER_A}`]: offer(OFFER_A, "8712345678906", true),
  [`GET /retailer/offers/${OFFER_B}`]: offer(OFFER_B, "8712345678913", false),
  [`GET /retailer/offers/${OFFER_B}/not-for-sale-reasons`]: reasons,
  "GET /retailer/orders": (r: any) => (r.query?.status === "SHIPPED" ? { orders: [] } : orderList),
  "GET /retailer/orders/A100": order("A100", "2026-12-17"),
  "GET /retailer/orders/A200": order("A200", "2026-12-15"),
  "GET /retailer/invoices": {
    invoiceListItems: [
      {
        invoiceId: "4500022543921",
        invoiceMediaTypes: { availableMediaTypes: [V10, "application/vnd.retailer.v10+pdf"] },
        invoicePeriod: { startDate: 1761951600000, endDate: 1764457200000 },
        invoiceType: "ALL_IN_ONE",
        issueDate: 1764543600,
        legalMonetaryTotal: { lineExtensionAmount: { amount: -76.45, currencyID: "EUR" }, payableAmount: { amount: -73.6, currencyID: "EUR" }, taxExclusiveAmount: { amount: -76.45, currencyID: "EUR" }, taxInclusiveAmount: { amount: -73.6, currencyID: "EUR" } },
        specificationMediaTypes: { availableMediaTypes: [V10] },
      },
    ],
    period: "2026-11-17T00:00:00+01:00/2026-12-15T00:00:00+01:00",
  },
  "GET /retailer/invoices/4500022543921": invoice,
  "GET /retailer/invoices/4500022543921/specification": spec,
};

const { ctx, requests } = makeCtx({ routes });
const last = () => requests.at(-1)! as any;

// --- list_offers: v11, filters en vorm
let r: any = await listOffers({ page_size: 1 }, ctx);
assert.equal(last().path, "/retailer/offers");
assert.equal(last().headers.accept, V11);
assert.equal(last().query["page-size"], 1);
assert.equal(r.count, 1);
assert.equal(r.next_cursor, "C2");
const o = r.offers[0];
assert.equal(o.offer_id, OFFER_A);
assert.equal(o.price, 89.95);
assert.deepEqual(o.bundle_prices[1], { quantity: 2, unit_price: 84.95 });
assert.deepEqual(o.stock, { amount: 4, corrected: 3, managed_by_retailer: false });
assert.deepEqual(o.for_sale, { NL: true, BE: true });
assert.deepEqual(o.fulfilment.delivery_promise, { min_days: 1, max_days: 3, ultimate_order_time: "15:00" });
assert.equal(o.economic_operator_id, "eo-123");
r = await listOffers({ cursor: "C2", ean: ["8712345678913", "8712345678906"], for_sale: false, modified_since: "2026-12-01", reference: "KP-913" }, ctx);
assert.deepEqual(last().query.eans, ["8712345678913", "8712345678906"]);
assert.equal(last().query["for-sale"], false);
assert.equal(last().query["last-modified-date-time"], "2026-12-01T00:00:00Z");
assert.equal(last().query.reference, "KP-913");
assert.equal(r.next_cursor, null);
assert.deepEqual(r.offers[0].for_sale, { NL: false, BE: true });
r = await listOffers({ ean: "8712345678906,8712345678913" }, ctx);
assert.deepEqual(last().query.eans, ["8712345678906", "8712345678913"]);
await fails(listOffers({ ean: ["12ab"] }, ctx), "invalid_input", /EAN/);
await fails(listOffers({ page_size: 500 }, ctx), "invalid_input");
await fails(listOffers({ cursor: "a b?c" }, ctx), "invalid_input");
await fails(listOffers({ modified_since: "gisteren" }, ctx), "invalid_input");

// --- get_offer en get_not_for_sale_reasons
r = await getOffer({ offer_id: OFFER_A }, ctx);
assert.equal(r.offer_id, OFFER_A);
assert.equal(r.not_for_sale, undefined); // overal te koop: geen tweede verzoek
assert.equal(last().path, `/retailer/offers/${OFFER_A}`);
assert.equal(last().headers.accept, V11);
r = await getOffer({ offer_id: OFFER_B }, ctx);
assert.equal(last().path, `/retailer/offers/${OFFER_B}/not-for-sale-reasons`);
assert.deepEqual(r.not_for_sale, [{ country: "NL", reasons: [{ category: "CONTENT", code: "1000-2", description: "Missing attributes", missing_attributes: ["Colour"] }] }]);
const before = requests.length;
r = await getOffer({ offer_id: OFFER_B, with_reasons: false }, ctx);
assert.equal(requests.length, before + 1);
r = await getReasons({ offer_id: OFFER_B }, ctx);
assert.equal(r.reason_count, 1);
assert.equal(r.countries[0].reasons[0].category, "CONTENT");
await fails(getOffer({ offer_id: "../orders" }, ctx), "invalid_input");
await fails(getReasons({ offer_id: "00000000-0000-0000-0000-000000000000" }, ctx), "not_found");

// --- list_orders: details, sortering op uiterste leverdatum, geen klantgegevens
r = await listOrders({}, ctx);
const orderReq = requests.find((x: any) => x.path === "/retailer/orders") as any;
assert.deepEqual(orderReq.query, { page: 1, "fulfilment-method": "FBR", status: "OPEN" });
assert.equal(orderReq.headers.accept, V10);
assert.equal(r.count, 2);
assert.deepEqual(r.orders.map((x: any) => x.order_id), ["A200", "A100"]); // 15 december eerst
assert.equal(r.orders[0].deliver_by, "2026-12-15");
const item = r.orders[1].items[0];
assert.equal(item.title, "Krabpaal Eik");
assert.equal(item.latest_delivery_date, "2026-12-17");
assert.equal(item.commission, 13.5);
assert.equal(item.offer_reference, "KP-001");
assert.equal(r.orders[1].country, "NL");
assert.equal(r.orders[0].items[0].cancellation_request, true);
assert.equal(r.next_page, null);
const text = JSON.stringify(r);
for (const secret of ["Testvoornaam", "Testachternaam", "Teststraat", "Teststad", "1234 AB", "example.invalid"]) assert.ok(!text.includes(secret), `list_orders leaks ${secret}`);
let n = requests.length;
r = await listOrders({ details: false, status: "all", fulfilment_method: "ALL", page: 2, changed_since: "2026-12-01" }, ctx);
assert.equal(requests.length, n + 1);
assert.deepEqual(last().query, { page: 2, "fulfilment-method": "ALL", status: "ALL", "latest-change-date": "2026-12-01" });
assert.equal(r.orders[0].title, undefined);
await fails(listOrders({ status: "CLOSED" }, ctx), "invalid_input");
await fails(listOrders({ changed_in_last_minutes: 90 }, ctx), "invalid_input");

// --- list_invoices
r = await listInvoices({}, ctx);
assert.deepEqual(last().query, {});
assert.equal(r.count, 1);
assert.deepEqual(r.invoices[0], {
  invoice_id: "4500022543921",
  type: "ALL_IN_ONE",
  issue_date: "2025-12-01",
  period: { start: "2025-11-01", end: "2025-11-30" },
  currency: "EUR",
  amount_excl_vat: -76.45,
  amount_incl_vat: -73.6,
  line_total: -76.45,
  payable_amount: -73.6,
  json_available: true,
  specification_json_available: true,
});
await listInvoices({ start_date: "2026-11-01", end_date: "2026-11-30" }, ctx);
assert.deepEqual(last().query, { "period-start-date": "2026-11-01", "period-end-date": "2026-11-30" });
await fails(listInvoices({ start_date: "2026-10-01", end_date: "2026-11-30" }, ctx), "invalid_input", /31 days/);
await fails(listInvoices({ start_date: "2026-10-01" }, ctx), "invalid_input");

// --- get_invoice: UBL compact, zonder adressen
r = await getInvoice({ invoice_id: "4500022543921" }, ctx);
assert.equal(r.issue_date, "2025-12-01");
assert.equal(r.currency, "EUR");
assert.equal(r.retailer, "Testwinkel");
assert.deepEqual(r.totals, { line_total: -76.45, amount_excl_vat: -76.45, amount_incl_vat: -73.6, payable_amount: -73.6, vat_amount: 2.85 });
assert.deepEqual(r.lines[1], { id: "4500022543921#COMMISSION", type: "COMMISSION", description: "Bemiddelingsbijdrage", quantity: 1, amount_excl_vat: 13.5, vat_percent: 21, vat_amount: 2.85 });
assert.ok(!JSON.stringify(r).includes("Teststraat"));
await fails(getInvoice({ invoice_id: "45/../1" }, ctx), "invalid_input");

// --- get_invoice_specification: samenvatting per soort, bestelling, filters
r = await getSpec({ invoice_id: "4500022543921" }, ctx);
assert.equal(last().query.page, 1);
assert.equal(r.transactions_on_page, 4);
assert.deepEqual(r.totals, { amount_excl_vat: -113.79, vat_amount: 3.39 });
assert.deepEqual(r.summary, [
  { type: "TURNOVER", count: 2, amount_excl_vat: -129.95, vat_amount: 0 },
  { type: "COMMISSION", count: 2, amount_excl_vat: 16.16, vat_amount: 3.39 },
]);
assert.equal(r.transactions[0].order_id, "A100");
assert.equal(r.transactions[0].ean, "8712345678906");
assert.deepEqual(r.transactions[3].properties, { Toelichting: "correctie" });
r = await getSpec({ invoice_id: "4500022543921", group_by: "order", type: "commission", limit: 0 }, ctx);
assert.deepEqual(r.summary.map((s: any) => s.order), ["A100", "A200"]);
assert.equal(r.transactions.length, 0);
assert.equal(r.truncated, true);
r = await getSpec({ invoice_id: "4500022543921", order_id: "A200" }, ctx);
assert.equal(r.matching, 2);
await fails(getSpec({ invoice_id: "4500022543921", group_by: "maand" }, ctx), "invalid_input");

// --- fouten van bol: 429 met limietheaders, 401, 403, 400
const errCtx = (status: number, body: any, headers?: Record<string, string>) => {
  const c = makeCtx({ routes: {} }).ctx as any;
  c.request = async () => {
    const e: any = new Error("error");
    e.status = status;
    e.data = body;
    e.headers = headers;
    throw e;
  };
  return c;
};
await fails(listOffers({}, errCtx(429, rateLimited.body, { "X-RateLimit-Limit": "25", "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "17" })), "rate_limited", /limit 25, remaining 0, reset in 17 s.*Wait 17 seconds/);
await fails(listOrders({}, makeCtx({ routes: { "GET /retailer/orders": rateLimited } }).ctx), "rate_limited", /Wait a minute/);
await fails(listInvoices({}, errCtx(401, { title: "Unauthorized", status: 401, detail: "Invalid token" })), "source_auth_failed", /client id and secret/);
await fails(listInvoices({}, errCtx(403, { title: "Forbidden", status: 403 })), "source_auth_failed", /refused access/);
await fails(
  listOffers({}, errCtx(400, { title: "Bad Request", status: 400, detail: "Bad request", violations: [{ name: "page-size", reason: "Must be at most 100." }] })),
  "invalid_input",
  /page-size: Must be at most 100/,
);
// Andere fouten gaan ongewijzigd door, zodat Tailr Core ze zelf indeelt (source_error, opnieuw proberen)
await assert.rejects(listOffers({}, errCtx(500, { title: "Internal Server Error" })), (e: any) => e.status === 500);

// --- manifest: elke code-functie is lezen en vraagt alleen GET-verzoeken
const manifest = JSON.parse(readFileSync(new URL("connector.json", base), "utf8"));
assert.equal(manifest.headers.Accept, V10);
assert.equal(manifest.auth.flow, "client_credentials");
// bol draait URL-codering niet terug: het ruwe id:geheim in de Basic-header (tailr-core #485)
assert.equal(manifest.auth.tokenAuth, "basic_raw");
for (const t of [...manifest.tools, ...manifest.scripts]) {
  assert.equal(t.level, "read", `${t.name} must be read`);
  if (t.method) assert.equal(t.method, "GET", `${t.name} must use GET`);
  for (const q of t.requests ?? []) assert.equal(q.method, "GET", `${t.name} requests must be GET`);
}
const index = JSON.parse(readFileSync(new URL("../index.json", base), "utf8"));
assert.equal(index.adapters.find((a: any) => a.id === "bol")?.version, manifest.version);
