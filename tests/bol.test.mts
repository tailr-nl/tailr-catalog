// Test van de bol-connector tegen een nagebootste Retailer API (v10) en Offer API (v11).
// bol heeft geen sandbox; de antwoorden volgen de vorm uit de specificaties en de demo-omgeving.
// Alle namen, ids en bedragen zijn verzonnen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { declaredCalls, fails, makeCtx } from "./mock.mts";

const base = new URL("../connectors/bol/", import.meta.url);
const tools = new URL("tools/", base).href;
const listOffers = (await import(tools + "list_offers.ts")).default;
const getOffer = (await import(tools + "get_offer.ts")).default;
const getReasons = (await import(tools + "get_not_for_sale_reasons.ts")).default;
const listOrders = (await import(tools + "list_orders.ts")).default;
const listInvoices = (await import(tools + "list_invoices.ts")).default;
const getInvoice = (await import(tools + "get_invoice.ts")).default;
const getInvoicePdf = (await import(tools + "get_invoice_pdf.ts")).default;
const getSpec = (await import(tools + "get_invoice_specification.ts")).default;
const createOffer = (await import(tools + "create_offer.ts")).default;
const updateOffer = (await import(tools + "update_offer.ts")).default;
const createShipment = (await import(tools + "create_shipment.ts")).default;
const addTrack = (await import(tools + "add_track_and_trace.ts")).default;
const listOperators = (await import(tools + "list_economic_operators.ts")).default;
const listProfiles = (await import(tools + "list_delivery_profiles.ts")).default;

const V10 = "application/vnd.retailer.v10+json";
const V11 = "application/vnd.retailer.v11+json";
const EO = "application/vnd.economic-operator.v1+json";
const DP = "application/vnd.delivery-promise.v1+json";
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
        laterField: "Onbekend veld",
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

const manifest = JSON.parse(readFileSync(new URL("connector.json", base), "utf8"));
const { ctx, requests } = makeCtx({ routes });
const calls = declaredCalls(manifest, ctx.request);
ctx.call = async (name, args) => calls[name]!(args);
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
// De code krijgt per bestelling alleen de regels en het land
// Per veld een lijst, alleen de gekozen velden: een onbekend veld op een regel komt niet mee
const itemsOf = await calls.get_order_items!({ order_id: "A100" });
assert.deepEqual([itemsOf.country, itemsOf.itemId, itemsOf.itemTitle, itemsOf.itemUnitPrice, itemsOf.itemLatestDeliveryDate], ["NL", ["A100-1"], ["Krabpaal Eik"], [89.95], ["2026-12-17"]]);
assert.ok(!("orderItems" in itemsOf) && !JSON.stringify(itemsOf).includes("Onbekend veld"));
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

// --- get_invoice_pdf: het bestand als base64, met de pdf-Accept, alleen voor apps
{
  const pdf = Buffer.from("%PDF-1.4\n\xff\xfe binair \x00\x80", "latin1");
  const m = makeCtx({ routes: { "GET /retailer/invoices/4500022543921": { __base64: pdf.toString("base64"), __headers: { "content-type": "application/pdf" } } } });
  const p = await getInvoicePdf({ invoice_id: "4500022543921" }, m.ctx);
  assert.equal(m.requests[0].headers.accept, "application/vnd.retailer.v10+pdf");
  assert.equal(m.requests[0].responseType, "base64");
  assert.equal(p.file_name, "bol-factuur-4500022543921.pdf");
  assert.equal(p.size, pdf.length);
  assert.ok(Buffer.from(p.file_base64, "base64").equals(pdf));
  await fails(getInvoicePdf({ invoice_id: "45/../1" }, m.ctx), "invalid_input");
  const oud = makeCtx({ routes: { "GET /retailer/invoices/1": { __base64: "", __oldCore: true } } });
  await fails(getInvoicePdf({ invoice_id: "1" }, oud.ctx), "script_error", /newer release/);
  const geen = makeCtx({ routes: { "GET /retailer/invoices/2": { __base64: Buffer.from("<html>").toString("base64") } } });
  await fails(getInvoicePdf({ invoice_id: "2" }, geen.ctx), "upstream_error");
  const groot = makeCtx({ routes: { "GET /retailer/invoices/3": { __base64: Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(800 * 1024)]).toString("base64") } } });
  await fails(getInvoicePdf({ invoice_id: "3" }, groot.ctx), "response_too_large");
}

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

// --- schrijven: een nagebootste Offer API die aanmaken en wijzigen onthoudt
const EO_ID = "0c6573a2-a80c-48b7-a03e-d5939f1173fa";
const PROFILE = "b864f14f-fbe3-45d2-b09b-3e4c4ebe5b67";
const NEW_ID = "1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const store: Record<string, any> = {
  [OFFER_A]: offer(OFFER_A, "8712345678906", true),
  [OFFER_B]: { ...offer(OFFER_B, "8712345678913", false), fulfilment: { method: "FBB" } },
};
let busy = false; // true: bol verwerkt al een wijziging (409)
const writeRoutes: Record<string, any> = {
  "POST /retailer/offers": (r: any) => {
    const exists = Object.values(store).some((o: any) => o.ean === r.body.ean && o.condition.category === r.body.condition.category);
    if (exists) return { __status: 409, body: { title: "Conflict", status: 409, detail: "Offer already exists" } };
    store[NEW_ID] = { offerId: NEW_ID, ...r.body };
    return { offerId: NEW_ID };
  },
  [`GET /retailer/offers/${OFFER_A}`]: () => store[OFFER_A],
  [`GET /retailer/offers/${OFFER_B}`]: () => store[OFFER_B],
  [`PATCH /retailer/offers/${OFFER_A}`]: (r: any) => {
    if (busy) return { __status: 409, body: { title: "Conflict", status: 409, detail: "The offer is being updated" } };
    Object.assign(store[OFFER_A], r.body);
    return null; // 204 zonder inhoud
  },
  [`PATCH /retailer/offers/${OFFER_B}`]: () => null,
  "GET /retailer/economic-operators": (r: any) => ({
    operators: [
      {
        id: EO_ID,
        externalReference: "fabrikant-1",
        name: "Testfabrikant B.V.",
        status: "VALID",
        address: { street: "Teststraat", houseNumber: "1", postalCode: "1234 AB", city: "Teststad", country: "NL" },
        contactInformation: { emailAddress: "x@example.invalid", phoneNumber: "+31600000000" },
      },
    ].filter((o) => !r.query?.name || o.name.toLowerCase().includes(String(r.query.name).toLowerCase())),
    page: { pageNumber: r.query?.page ?? 1, pageSize: r.query?.["page-size"] ?? 100, numberOfPages: 2, totalCount: 101 },
  }),
  "GET /retailer/delivery-promise/profiles": {
    profiles: [
      {
        profileId: PROFILE,
        name: "Standaard",
        isDefault: true,
        workingDays: [
          { dayOfWeek: "MONDAY", isDeliveryDay: true, latestOrderTime: "22:00", minCarrierDeliveryDays: 1, maxCarrierDeliveryDays: 2 },
          { dayOfWeek: "SUNDAY", isDeliveryDay: false, minCarrierDeliveryDays: 1, maxCarrierDeliveryDays: 1 },
        ],
      },
    ],
  },
};
const w = makeCtx({ routes: writeRoutes });
const wLast = () => w.requests.at(-1)! as any;
const base0 = { ean: "8712345678920", unit_price: 89.95, stock_amount: 5, economic_operator_id: EO_ID };

// create_offer: bol-levertijd, de juiste velden en mediatypes
r = await createOffer({ ...base0, min_days: 1, max_days: 2, reference: "KP-920", countries: "nl,BE", on_hold: true }, w.ctx);
assert.equal(wLast().method, "POST");
assert.equal(wLast().path, "/retailer/offers");
assert.equal(wLast().headers.accept, V11);
assert.equal(wLast().headers["content-type"], V11);
assert.deepEqual(wLast().body, {
  ean: "8712345678920",
  condition: { category: "NEW" },
  pricing: { bundlePrices: [{ quantity: 1, unitPrice: 89.95 }] },
  stock: { amount: 5, managedByRetailer: false },
  fulfilment: { method: "FBR", schedule: "BOL_DELIVERY_PROMISE", deliveryPromise: { minimumDaysToCustomer: 1, maximumDaysToCustomer: 2 } },
  economicOperatorId: EO_ID,
  reference: "KP-920",
  onHoldByRetailer: true,
  countryAvailabilities: [{ countryCode: "NL" }, { countryCode: "BE" }],
});
assert.equal(r.created, true);
assert.equal(r.offer_id, NEW_ID);
assert.equal(r.process_status_id, null);
assert.deepEqual(r.delivery, { schedule: "BOL_DELIVERY_PROMISE", min_days: 1, max_days: 2, ultimate_order_time: null });
assert.deepEqual(r.countries, ["NL", "BE"]);
// Dezelfde EAN en staat nog eens: bol 409, als conflict met uitleg
await fails(createOffer({ ...base0, min_days: 1, max_days: 2 }, w.ctx), "conflict", /already has an offer.*update_offer/);
// Binnen 24 uur met besteltijd; eigen leverprofiel; tweedehands; bol geeft een processStatusId
const w2 = makeCtx({ routes: { "POST /retailer/offers": { offerId: NEW_ID, processStatusId: "1234567" } } });
r = await createOffer({ ...base0, min_days: 0, max_days: 1, ultimate_order_time: "23:00", condition: "good", unit_price: "12,5" }, w2.ctx);
const sent = (w2.requests.at(-1) as any).body;
assert.deepEqual(sent.fulfilment.deliveryPromise, { minimumDaysToCustomer: 0, maximumDaysToCustomer: 1, ultimateOrderTime: "23:00" });
assert.deepEqual(sent.condition, { category: "SECONDHAND", state: "GOOD" });
assert.equal(sent.pricing.bundlePrices[0].unitPrice, 12.5);
assert.equal(sent.reference, undefined);
assert.equal(sent.countryAvailabilities, undefined);
assert.equal(r.process_status_id, "1234567");
assert.equal(r.condition, "GOOD");
await createOffer({ ...base0, profile_id: PROFILE }, w2.ctx);
assert.deepEqual((w2.requests.at(-1) as any).body.fulfilment, { method: "FBR", schedule: "MY_DELIVERY_PROMISE", profileId: PROFILE });

// create_offer: invoer die bol niet toestaat gaat niet de deur uit
n = w2.requests.length;
await fails(createOffer({ ...base0, min_days: 1, max_days: 3 }, w2.ctx), "invalid_input", /1 to 3 days.*0-1, 1-2, 2-3, 3-5, 4-8, 1-8/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 1 }, w2.ctx), "invalid_input", /does not allow/);
await fails(createOffer({ ...base0, min_days: 0, max_days: 1 }, w2.ctx), "invalid_input", /ultimate_order_time/);
await fails(createOffer({ ...base0, min_days: 0, max_days: 1, ultimate_order_time: "11:00" }, w2.ctx), "invalid_input", /12:00 to 23:00/);
await fails(createOffer({ ...base0, min_days: 2, max_days: 3, ultimate_order_time: "15:00" }, w2.ctx), "invalid_input", /only applies/);
await fails(createOffer({ ...base0, min_days: 2 }, w2.ctx), "invalid_input", /both min_days and max_days/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, profile_id: PROFILE }, w2.ctx), "invalid_input", /not both/);
await fails(createOffer({ ...base0 }, w2.ctx), "invalid_input", /delivery time/);
await fails(createOffer({ ...base0, profile_id: "../x" }, w2.ctx), "invalid_input", /profile_id/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, unit_price: 0.5 }, w2.ctx), "invalid_input", /unit_price/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, unit_price: 9.999 }, w2.ctx), "invalid_input", /two decimals/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, stock_amount: -1 }, w2.ctx), "invalid_input", /stock_amount/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, stock_amount: 2.5 }, w2.ctx), "invalid_input", /stock_amount/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, economic_operator_id: undefined }, w2.ctx), "invalid_input", /economic_operator_id/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, condition: "REFURBISHED" }, w2.ctx), "invalid_input", /condition/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, countries: ["NL", "DE"] }, w2.ctx), "invalid_input", /NL, BE/);
await fails(createOffer({ ...base0, min_days: 1, max_days: 2, reference: "x".repeat(101) }, w2.ctx), "invalid_input", /reference/);
await fails(createOffer({ ...base0, ean: "abc", min_days: 1, max_days: 2 }, w2.ctx), "invalid_input", /EAN/);
assert.equal(w2.requests.length, n, "invalid input must not reach bol");

// update_offer: alleen voorraad = één PATCH, zonder eerst te lezen
n = w.requests.length;
r = await updateOffer({ offer_id: OFFER_A, stock_amount: 7 }, w.ctx);
assert.equal(w.requests.length, n + 1);
assert.equal(wLast().method, "PATCH");
assert.equal(wLast().path, `/retailer/offers/${OFFER_A}`);
assert.equal(wLast().headers["content-type"], V11);
assert.deepEqual(wLast().body, { stock: { amount: 7 } });
assert.deepEqual(r, { updated: true, offer_id: OFFER_A, changed: ["stock_amount"], stock_amount: 7 });
// Prijs: eerst lezen, staffel vanaf 2 stuks blijft staan
r = await updateOffer({ offer_id: OFFER_A, unit_price: 87.5, min_days: 2, max_days: 3, on_hold: false, reference: "KP-NEW" }, w.ctx);
assert.equal(w.requests.at(-2)!.method, "GET");
assert.deepEqual(wLast().body, {
  reference: "KP-NEW",
  onHoldByRetailer: false,
  pricing: { bundlePrices: [{ quantity: 1, unitPrice: 87.5 }, { quantity: 2, unitPrice: 84.95 }] },
  fulfilment: { method: "FBR", schedule: "BOL_DELIVERY_PROMISE", deliveryPromise: { minimumDaysToCustomer: 2, maximumDaysToCustomer: 3 } },
});
assert.deepEqual(r.changed, ["reference", "on_hold", "unit_price", "delivery"]);
assert.deepEqual(r.bundle_prices, [{ quantity: 1, unit_price: 87.5 }, { quantity: 2, unit_price: 84.95 }]);
assert.equal(store[OFFER_A].reference, "KP-NEW");
// Een prijs onder de staffel: duidelijke fout, geen PATCH
n = w.requests.length;
await fails(updateOffer({ offer_id: OFFER_A, unit_price: 80 }, w.ctx), "invalid_input", /bundle price for 2 pieces/);
assert.equal(wLast().method, "GET");
// Levertijd van een FBB-aanbieding: bol bepaalt die
await fails(updateOffer({ offer_id: OFFER_B, profile_id: PROFILE }, w.ctx), "invalid_input", /FBB/);
// Gelijktijdige wijziging: 409 wordt conflict
busy = true;
await fails(updateOffer({ offer_id: OFFER_A, stock_amount: 3 }, w.ctx), "conflict", /another change to this offer at the same time.*Nothing was changed/);
busy = false;
// Niets te wijzigen, EAN of staat wijzigen, onbekende aanbieding
await fails(updateOffer({ offer_id: OFFER_A }, w.ctx), "invalid_input", /Nothing to change/);
await fails(updateOffer({ offer_id: OFFER_A, ean: "8712345678906", stock_amount: 1 }, w.ctx), "invalid_input", /EAN or condition/);
await fails(updateOffer({ offer_id: OFFER_A, min_days: 3, max_days: 4 }, w.ctx), "invalid_input", /3 to 4 days/);
await fails(updateOffer({ offer_id: "../orders", stock_amount: 1 }, w.ctx), "invalid_input");
await fails(updateOffer({ offer_id: "00000000-0000-0000-0000-000000000000", unit_price: 10 }, w.ctx), "not_found");

// list_economic_operators: eigen mediatype, zonder adres en contactgegevens
r = await listOperators({ name: "testfab" }, w.ctx);
assert.equal(wLast().headers.accept, EO);
assert.deepEqual(wLast().query, { page: 1, "page-size": 100, name: "testfab" });
assert.deepEqual(r.operators, [{ economic_operator_id: EO_ID, name: "Testfabrikant B.V.", status: "VALID", external_reference: "fabrikant-1", country: "NL" }]);
assert.equal(r.next_page, 2);
assert.equal(r.total, 101);
for (const secret of ["Teststraat", "1234 AB", "example.invalid", "+316"]) assert.ok(!JSON.stringify(r).includes(secret), `list_economic_operators leaks ${secret}`);
r = await listOperators({ page: 2, page_size: 25 }, w.ctx);
assert.equal(r.next_page, null);
await fails(listOperators({ page_size: 10 }, w.ctx), "invalid_input");

// list_delivery_profiles
r = await listProfiles({}, w.ctx);
assert.equal(wLast().headers.accept, DP);
assert.equal(r.count, 1);
assert.deepEqual(r.profiles[0], {
  profile_id: PROFILE,
  name: "Standaard",
  is_default: true,
  working_days: [
    { day: "MONDAY", delivery_day: true, latest_order_time: "22:00", min_carrier_days: 1, max_carrier_days: 2 },
    { day: "SUNDAY", delivery_day: false, latest_order_time: null, min_carrier_days: 1, max_carrier_days: 1 },
  ],
});

// --- productcontent (Product Content API v10)
const submitContent = (await import(tools + "submit_product_content.ts")).default;
const uploadReport = (await import(tools + "get_content_upload_report.ts")).default;
const catalogProduct = (await import(tools + "get_catalog_product.ts")).default;
const chunkRecs = (await import(tools + "get_chunk_recommendations.ts")).default;
const UPLOAD_ID = "06488b79-e6c9-4cd7-888b-79e6c9bcd7db";
const EAN_1 = "8712345678920";
const EAN_2 = "8712345678937";
let contentLimit = false; // true: bol geeft 429 op het tweede product
const contentRoutes: Record<string, any> = {
  "POST /retailer/content/products": (r: any) => {
    const ean = r.body.attributes[0].values[0].value;
    if (contentLimit && ean === EAN_2) return { __status: 429, body: { title: "Too Many Requests", status: 429 } };
    if (ean === "8712345678944") return { __status: 400, body: { title: "Bad Request", status: 400, detail: "Bad request", violations: [{ name: "attributes[1].values[0].value", reason: "size must be between 1 and 10000" }] } };
    return { processStatusId: ean === EAN_1 ? "1111" : "2222", entityId: null, eventType: "CREATE_PRODUCT_CONTENT", description: "Create content", status: "PENDING", createTimestamp: "2026-12-15T10:00:00+01:00", links: [] };
  },
  [`GET /retailer/content/upload-report/${UPLOAD_ID}`]: {
    uploadId: UPLOAD_ID,
    language: "nl",
    status: "COMPLETED",
    attributes: [
      { id: "EAN", values: [{ value: EAN_1 }], status: "PUBLISHED", subStatus: "VALID_EAN", subStatusDescription: "EAN is valid." },
      { id: "Product Height", values: [{ value: "120", unitId: "unece.unit.CMT" }], status: "PUBLISHED", subStatus: "SELECTED", subStatusDescription: "Selected." },
      { id: "Type of Scratching Furniture", values: [{ value: "Kattenboom XL" }], status: "DECLINED", subStatus: "VALIDATION_FAILED_INVALID_LOV_VALUE", subStatusDescription: "The value is not in the list." },
    ],
    assets: [{ url: "https://example.invalid/front.jpg", labels: ["FRONT"], status: "DECLINED", subStatus: "DOWNLOAD_FAILED_404", subStatusDescription: "Failed to download." }],
  },
  [`GET /retailer/content/catalog-products/${EAN_1}`]: {
    published: true,
    gpc: { chunkId: "80001983" },
    enrichment: { status: 1 },
    attributes: [
      { id: "Name", values: [{ value: "Krabpaal Test 120 cm" }] },
      { id: "Product Height", values: [{ value: "120", unitId: "unece.unit.CMT" }] },
      { id: "Type of Scratching Furniture", values: [{ value: "Krabpaal", valueId: "700012345" }] },
    ],
    parties: [{ name: "Testmerk", type: "Brand", role: "BRAND" }],
    series: [{ name: "Testserie" }],
  },
  // De functionele documentatie toont een lijst products; de specificatie één product
  [`GET /retailer/content/catalog-products/${EAN_2}`]: { products: [{ published: false, gpc: { chunkId: "80020009" }, enrichment: { status: 0 }, attributes: [], parties: [] }] },
  "POST /retailer/content/chunk-recommendations": {
    recommendations: [{ predictions: [{ chunkId: "80020009", probability: 0.104 }, { chunkId: "80001983", probability: 0.812 }, { chunkId: "30007020", probability: 0.02 }] }],
  },
};
const cx = makeCtx({ routes: contentRoutes });
const cLast = () => cx.requests.at(-1)! as any;

// submit_product_content: attributen als object, merk en fabrikant als gewone attributen, foto's met labels
const description =
  '<h2 class="x">Stevig</h2><p style="color:red">Een <strong>krabpaal</strong> van <a href="https://example.invalid">sisal</a>.</p><script>alert(1)</script><ul><li>120 cm</li></ul><img src="x.jpg"><br/>Prijs < 100';
r = await submitContent(
  {
    products: [
      {
        ean: EAN_1,
        attributes: {
          Name: "  Krabpaal <b>Test</b>   120 cm ",
          Description: description,
          Brand: "Testmerk",
          "Product Classification": "80001983",
          "Manufacturer Name": "Testfabrikant B.V.",
          "Manufacturer Address": "Teststraat 1, 1234 AB Teststad",
          "Manufacturer Email": "info@example.invalid",
          "Product Height": { value: 120, unit_id: "unece.unit.CMT" },
          Colour: ["Grijs", "Wit"],
          "Family Key": "",
        },
        assets: [{ url: "https://example.invalid/front.jpg", labels: "front" }, { url: "https://example.invalid/side.jpg", labels: ["SIDE", "DETAIL"] }],
      },
      { ean: EAN_2, attributes: [{ id: "Colour", values: [{ value: "Zwart" }] }] },
    ],
  },
  cx.ctx,
);
assert.equal(cx.requests.length, 2);
const first = cx.requests[0] as any;
assert.equal(first.method, "POST");
assert.equal(first.path, "/retailer/content/products");
assert.equal(first.headers.accept, V10);
assert.equal(first.headers["content-type"], V10);
assert.equal(first.body.language, "nl");
const sentAttr = Object.fromEntries(first.body.attributes.map((a: any) => [a.id, a.values]));
assert.deepEqual(first.body.attributes[0], { id: "EAN", values: [{ value: EAN_1 }] });
assert.deepEqual(sentAttr.Name, [{ value: "Krabpaal Test 120 cm" }]);
assert.deepEqual(sentAttr.Brand, [{ value: "Testmerk" }]);
assert.deepEqual(sentAttr["Product Height"], [{ value: "120", unitId: "unece.unit.CMT" }]);
assert.deepEqual(sentAttr.Colour, [{ value: "Grijs" }, { value: "Wit" }]);
assert.equal(sentAttr["Family Key"], undefined);
const cleaned = sentAttr.Description[0].value;
assert.equal(cleaned, "Stevig <p>Een <strong>krabpaal</strong> van sisal.</p> <ul><li>120 cm</li></ul><br>Prijs &lt; 100");
for (const bad of ["<h2", "<a ", "<script", "alert", "<img", "style=", "class="]) assert.ok(!cleaned.includes(bad), `description keeps ${bad}`);
assert.deepEqual(first.body.assets, [{ url: "https://example.invalid/front.jpg", labels: ["FRONT"] }, { url: "https://example.invalid/side.jpg", labels: ["SIDE", "DETAIL"] }]);
assert.deepEqual((cx.requests[1] as any).body, { language: "nl", attributes: [{ id: "EAN", values: [{ value: EAN_2 }] }, { id: "Colour", values: [{ value: "Zwart" }] }] });
assert.equal(r.sent, 2);
assert.equal(r.failed, 0);
assert.deepEqual(r.products[0], {
  ean: EAN_1,
  attributes: ["EAN", "Name", "Description", "Brand", "Product Classification", "Manufacturer Name", "Manufacturer Address", "Manufacturer Email", "Product Height", "Colour"],
  assets: 2,
  skipped_empty: ["Family Key"],
  description_removed_tags: ["a", "h2", "img", "script"],
  sent: true,
  process_status_id: "1111",
  status: "PENDING",
  event_type: "CREATE_PRODUCT_CONTENT",
});
assert.deepEqual(r.products[1].missing_for_new_product, ["Name", "Product Classification", "Manufacturer Name", "Manufacturer Address", "Manufacturer Email"]);
assert.deepEqual(r.products[1].missing_for_level_1, ["Brand", "Description"]);
assert.match(r.next, /get_process_status.*upload_id.*get_content_upload_report/);
// Geen merk meegegeven: dan ook geen merk naar bol (geen vaste waarde in de connector)
assert.ok(!(cx.requests[1] as any).body.attributes.some((a: any) => a.id === "Brand"));

// Taal en één product als object; de bol-lijstvorm mag ook
await submitContent({ language: "nl-be", products: { ean: EAN_1, attributes: { Colour: "Grijs" } } }, cx.ctx);
assert.equal(cLast().body.language, "nl-BE");

// bol 429 op het tweede product: het eerste is verstuurd, de rest niet
contentLimit = true;
n = cx.requests.length;
r = await submitContent({ products: [{ ean: EAN_1, attributes: { Colour: "Grijs" } }, { ean: EAN_2, attributes: { Colour: "Grijs" } }, { ean: "8712345678951", attributes: { Colour: "Grijs" } }] }, cx.ctx);
contentLimit = false;
assert.equal(cx.requests.length, n + 2);
assert.equal(r.sent, 1);
assert.equal(r.failed, 2);
assert.equal(r.products[1].error.code, "rate_limited");
assert.equal(r.products[2].not_sent, true);
// Eén product dat bol weigert: gewoon de fout, met de melding van bol
await fails(submitContent({ products: [{ ean: "8712345678944", attributes: { Colour: "Grijs" } }] }, cx.ctx), "invalid_input", /size must be between/);

// Foute invoer gaat niet de deur uit
n = cx.requests.length;
await fails(submitContent({}, cx.ctx), "invalid_input", /products/);
await fails(submitContent({ products: Array.from({ length: 11 }, (_, i) => ({ ean: `87123456789${String(i).padStart(2, "0")}`, attributes: { Colour: "x" } })) }, cx.ctx), "invalid_input", /At most 10/);
await fails(submitContent({ products: [{ ean: "abc", attributes: { Colour: "x" } }] }, cx.ctx), "invalid_input", /EAN/);
await fails(submitContent({ products: [{ ean: EAN_1 }] }, cx.ctx), "invalid_input", /nothing to send/);
await fails(submitContent({ products: [{ ean: EAN_1, attributes: { Colour: "x" } }, { ean: EAN_1, attributes: { Brand: "y" } }] }, cx.ctx), "invalid_input", /twice/);
await fails(submitContent({ products: [{ ean: EAN_1, attributes: { Name: "x".repeat(251) } }] }, cx.ctx), "invalid_input", /251 characters.*250/);
await fails(submitContent({ products: [{ ean: EAN_1, attributes: { Description: "<p>" + "x".repeat(3000) + "</p>" } }] }, cx.ctx), "invalid_input", /3007 characters.*3000/);
await fails(submitContent({ products: [{ ean: EAN_1, attributes: { EAN: "8712345678999", Colour: "x" } }] }, cx.ctx), "invalid_input", /EAN differs/);
await fails(submitContent({ products: [{ ean: EAN_1, attributes: { Colour: "x", colour: "y" } }] }, cx.ctx), "invalid_input", /twice/);
await fails(submitContent({ products: [{ ean: EAN_1, attributes: { "Fan Merchandise": true } }] }, cx.ctx), "invalid_input", /"Y" or "N"/);
await fails(submitContent({ products: [{ ean: EAN_1, attributes: "Brand=x" }] }, cx.ctx), "invalid_input", /attributes must be an object/);
await fails(submitContent({ products: [{ ean: EAN_1, assets: [{ url: "ftp://x/y.jpg", labels: ["FRONT"] }] }] }, cx.ctx), "invalid_input", /url/);
await fails(submitContent({ products: [{ ean: EAN_1, assets: [{ url: "https://example.invalid/a.jpg" }] }] }, cx.ctx), "invalid_input", /one or two labels/);
await fails(submitContent({ products: [{ ean: EAN_1, assets: [{ url: "https://example.invalid/a.jpg", labels: ["A", "B", "C"] }] }] }, cx.ctx), "invalid_input", /one or two labels/);
await fails(submitContent({ products: [{ ean: EAN_1, assets: Array.from({ length: 31 }, () => ({ url: "https://example.invalid/a.jpg", labels: ["FRONT"] })) }] }, cx.ctx), "invalid_input", /at most 30/);
await fails(submitContent({ language: "de", products: [{ ean: EAN_1, attributes: { Colour: "x" } }] }, cx.ctx), "invalid_input", /language/);
// Fout in het tweede product: ook het eerste gaat niet weg
await fails(submitContent({ products: [{ ean: EAN_1, attributes: { Colour: "x" } }, { ean: EAN_2, attributes: { Name: "" } }] }, cx.ctx), "invalid_input", /nothing to send/);
assert.equal(cx.requests.length, n, "invalid content must not reach bol");

// get_content_upload_report: per attribuut status en reden
r = await uploadReport({ upload_id: UPLOAD_ID }, cx.ctx);
assert.equal(cLast().path, `/retailer/content/upload-report/${UPLOAD_ID}`);
assert.equal(cLast().headers.accept, V10);
assert.equal(r.complete, true);
assert.deepEqual(r.counts, { published: 2, declined: 2, in_progress: 0 });
assert.deepEqual(r.attributes[1], { id: "Product Height", values: ["120 unece.unit.CMT"], status: "PUBLISHED", sub_status: "SELECTED", reason: "Selected." });
r = await uploadReport({ upload_id: UPLOAD_ID, only_problems: true }, cx.ctx);
assert.deepEqual(r.attributes.map((a: any) => a.id), ["Type of Scratching Furniture"]);
assert.equal(r.attributes[0].sub_status, "VALIDATION_FAILED_INVALID_LOV_VALUE");
assert.deepEqual(r.assets, [{ url: "https://example.invalid/front.jpg", labels: ["FRONT"], status: "DECLINED", sub_status: "DOWNLOAD_FAILED_404", reason: "Failed to download." }]);
assert.deepEqual(r.counts, { published: 2, declined: 2, in_progress: 0 });
await fails(uploadReport({ upload_id: "00000000-0000-0000-0000-000000000000" }, cx.ctx), "not_found", /about an hour|within an hour.*28 days/);
await fails(uploadReport({ upload_id: "../offers" }, cx.ctx), "invalid_input");

// get_catalog_product: compact, met taal als header
r = await catalogProduct({ ean: EAN_1 }, cx.ctx);
assert.equal(cLast().path, `/retailer/content/catalog-products/${EAN_1}`);
assert.equal(cLast().headers["accept-language"], "nl");
assert.deepEqual(r, {
  ean: EAN_1,
  language: "nl",
  published: true,
  chunk_id: "80001983",
  enrichment_level: 1,
  brand: "Testmerk",
  parties: [{ name: "Testmerk", role: "BRAND", type: "Brand" }],
  series: ["Testserie"],
  attributes: [
    { id: "Name", values: [{ value: "Krabpaal Test 120 cm" }] },
    { id: "Product Height", values: [{ value: "120", unit_id: "unece.unit.CMT" }] },
    { id: "Type of Scratching Furniture", values: [{ value: "Krabpaal", value_id: "700012345" }] },
  ],
});
r = await catalogProduct({ ean: EAN_2, language: "fr" }, cx.ctx);
assert.equal(cLast().headers["accept-language"], "fr");
assert.equal(r.published, false);
assert.equal(r.chunk_id, "80020009");
assert.equal(r.enrichment_level, 0);
assert.equal(r.brand, null);
await fails(catalogProduct({ ean: "8712345678999" }, cx.ctx), "not_found", /new product.*Product Classification/);

// get_chunk_recommendations: naam en omschrijving, hoogste kans eerst
r = await chunkRecs({ name: "Krabpaal <b>XL</b> grijs", description: "<div>Hoge krabpaal</div>" }, cx.ctx);
assert.equal(cLast().method, "POST");
assert.equal(cLast().headers["content-type"], V10);
assert.deepEqual(cLast().body, { productContents: [{ attributes: [{ id: "Name", values: [{ value: "Krabpaal XL grijs" }] }, { id: "Description", values: [{ value: "Hoge krabpaal" }] }] }] });
assert.deepEqual(r.recommendations.map((x: any) => x.chunk_id), ["80001983", "80020009", "30007020"]);
assert.equal(r.recommendations[0].probability, 0.812);
await chunkRecs({ name: "Krabpaal" }, cx.ctx);
assert.deepEqual(cLast().body.productContents[0].attributes.map((a: any) => a.id), ["Name"]);
await fails(chunkRecs({}, cx.ctx), "invalid_input", /name/);

// --- get_product_ratings: per aantal sterren, totaal en gemiddelde; 404 is leeg, geen fout
const productRatings = (await import(tools + "get_product_ratings.ts")).default;
const RAGDOLL = "8712345678951";
const BOBTAIL = "8712345678968";
const MAND = "8712345678975";
const rx = makeCtx({
  routes: {
    [`GET /retailer/products/${RAGDOLL}/ratings`]: { ratings: [{ rating: 1, count: 0 }, { rating: 2, count: 0 }, { rating: 3, count: 0 }, { rating: 4, count: 1 }, { rating: 5, count: 8 }] },
    [`GET /retailer/products/${BOBTAIL}/ratings`]: { ratings: [{ rating: 5, count: 2 }, { rating: 4, count: 2 }, { rating: 3, count: 1 }, { rating: 2, count: 1 }, { rating: 1, count: 2 }] },
    // bol laat sterren zonder beoordelingen soms weg; onbekende waarden tellen niet mee
    [`GET /retailer/products/${MAND}/ratings`]: { ratings: [{ rating: 4, count: 1 }, { rating: 5, count: 1 }, { rating: 6, count: 3 }, { rating: 3, count: null }] },
    "GET /retailer/products/8712345678982/ratings": { __status: 500, body: { title: "Internal Server Error", status: 500 } },
  },
});
r = await productRatings({ ean: RAGDOLL }, rx.ctx);
assert.equal((rx.requests.at(-1) as any).path, `/retailer/products/${RAGDOLL}/ratings`);
assert.equal((rx.requests.at(-1) as any).method, "GET");
assert.equal((rx.requests.at(-1) as any).headers.accept, V10);
assert.deepEqual(r, { ean: RAGDOLL, found: true, count: 9, average: 4.9, stars: { "1": 0, "2": 0, "3": 0, "4": 1, "5": 8 } });
r = await productRatings({ ean: BOBTAIL }, rx.ctx);
assert.equal(r.count, 8);
assert.equal(r.average, 3.1); // 25 / 8 = 3,125
assert.deepEqual(r.stars, { "1": 2, "2": 1, "3": 1, "4": 2, "5": 2 });
r = await productRatings({ ean: ` ${MAND} ` }, rx.ctx);
assert.deepEqual(r, { ean: MAND, found: true, count: 2, average: 4.5, stars: { "1": 0, "2": 0, "3": 0, "4": 1, "5": 1 } });
// 404: nog geen beoordelingen
r = await productRatings({ ean: "8712345678999" }, rx.ctx);
assert.deepEqual(r, { ean: "8712345678999", found: false, count: 0, average: null, stars: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } });
// een leeg antwoord is ook geen fout
r = await productRatings({ ean: RAGDOLL }, makeCtx({ routes: { [`GET /retailer/products/${RAGDOLL}/ratings`]: {} } }).ctx);
assert.deepEqual(r, { ean: RAGDOLL, found: true, count: 0, average: null, stars: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } });
// andere fouten blijven fouten
await assert.rejects(productRatings({ ean: "8712345678982" }, rx.ctx));
const ratingCalls = rx.requests.length;
await fails(productRatings({ ean: "../offers" }, rx.ctx), "invalid_input", /EAN/);
await fails(productRatings({}, rx.ctx), "invalid_input");
assert.equal(rx.requests.length, ratingCalls);

// --- create_shipment: één POST in v10, bol verwerkt het later
const ship = makeCtx({ routes: { "POST /retailer/shipments": (q: any) => (q.body.orderItems[0].orderItemId === "weg"
  ? { __status: 400, body: { title: "Bad request", detail: "Order item is not open" } }
  : { processStatusId: "ps-9", eventType: "CREATE_SHIPMENT", status: "PENDING" }) } });
r = await createShipment({ items: [{ order_item_id: "101" }, { order_item_id: "102", quantity: 2 }], transporter_code: "tnt", track_and_trace: " 3STEST0000001 ", shipment_reference: "10999" }, ship.ctx);
assert.deepEqual(r, { accepted: true, process_status_id: "ps-9", status: "PENDING", error: null });
assert.deepEqual(ship.requests[0]!.body, {
  orderItems: [{ orderItemId: "101" }, { orderItemId: "102", quantity: 2 }],
  transport: { transporterCode: "TNT", trackAndTrace: "3STEST0000001" },
  shipmentReference: "10999",
});
assert.equal((ship.requests[0] as any).headers["content-type"], V10);
await createShipment({ items: [{ order_item_id: "101" }], transporter_code: "OTHER" }, ship.ctx);
assert.deepEqual(ship.requests[1]!.body, { orderItems: [{ orderItemId: "101" }], transport: { transporterCode: "OTHER" } });
await fails(createShipment({ items: [{ order_item_id: "weg" }], transporter_code: "TNT" }, ship.ctx), "invalid_input", /not open/);
const shipCalls = ship.requests.length;
for (const bad of [
  { items: [] }, { items: [{ order_item_id: "" }] }, { items: [{ order_item_id: "1" }, { order_item_id: "1" }] }, { items: [{ order_item_id: "1", quantity: 0 }] },
  { transporter_code: "POSTNL" }, { transporter_code: "TNT_EXTRA" }, { track_and_trace: "https://postnl.nl/x" }, { shipment_reference: "x".repeat(91) },
]) await fails(createShipment({ items: [{ order_item_id: "1" }], transporter_code: "TNT", ...bad }, ship.ctx), "invalid_input");
assert.equal(ship.requests.length, shipCalls, "ongeldige invoer mag bol niet bereiken");

// --- add_track_and_trace: één PUT in v10 op het transport, bol verwerkt het later
const later = makeCtx({ routes: {
  "PUT /retailer/transports/312778947": { processStatusId: "ps-10", eventType: "CHANGE_TRANSPORT", status: "PENDING" },
  "PUT /retailer/transports/1": { __status: 400, body: { title: "Bad request", detail: "Track and trace already present" } },
} });
r = await addTrack({ transport_id: "312778947", track_and_trace: " 3STEST0000002 " }, later.ctx);
assert.deepEqual(r, { accepted: true, process_status_id: "ps-10", status: "PENDING", error: null });
assert.deepEqual(later.requests[0]!.body, { trackAndTrace: "3STEST0000002" });
assert.equal((later.requests[0] as any).headers["content-type"], V10);
assert.equal((later.requests[0] as any).headers.accept, V10);
await addTrack({ transport_id: "312778947", track_and_trace: "3STEST0000002", transporter_code: "tnt" }, later.ctx);
assert.deepEqual(later.requests[1]!.body, { trackAndTrace: "3STEST0000002", transporterCode: "TNT" });
await fails(addTrack({ transport_id: "1", track_and_trace: "3STEST0000002" }, later.ctx), "invalid_input", /already present/);
for (const bad of [{ transport_id: "" }, { transport_id: "../orders" }, { track_and_trace: "" }, { track_and_trace: undefined }, { track_and_trace: "https://postnl.nl/x" }, { transporter_code: "POSTNL" }])
  await fails(addTrack({ transport_id: "312778947", track_and_trace: "3STEST0000002", ...bad }, later.ctx), "invalid_input");
assert.equal(later.requests.length, 3, "ongeldige invoer mag bol niet bereiken");

// --- manifest: alleen create_offer, update_offer, submit_product_content, create_shipment en add_track_and_trace schrijven; al het andere is lezen met GET
// (behalve get_chunk_recommendations: bol wil die vraag als POST, er verandert niets)
assert.equal(manifest.headers.Accept, V10);
assert.equal(manifest.auth.flow, "client_credentials");
// bol draait URL-codering niet terug: het ruwe id:geheim in de Basic-header (tailr-core #485)
assert.equal(manifest.auth.tokenAuth, "basic_raw");
const WRITES: Record<string, string[]> = {
  create_offer: ["POST /retailer/offers"],
  update_offer: ["GET /retailer/offers/*", "PATCH /retailer/offers/*"],
  submit_product_content: ["POST /retailer/content/products"],
  create_shipment: ["POST /retailer/shipments"],
  add_track_and_trace: ["PUT /retailer/transports/*"],
  create_subscription: ["GET /retailer/subscriptions", "POST /retailer/subscriptions", "POST /retailer/subscriptions/with-removal-token"],
  test_subscription: ["POST /retailer/subscriptions/test/*"],
};
const READS_WITH_POST: Record<string, string[]> = { get_chunk_recommendations: ["POST /retailer/content/chunk-recommendations"] };
for (const t of [...manifest.tools, ...manifest.scripts]) {
  if (t.name === "delete_subscription") {
    assert.equal(t.level, "admin");
    assert.equal(t.confirmationRequired, true);
    assert.deepEqual(t.requests, [{ method: "DELETE", path: "/retailer/subscriptions/*" }]);
    continue;
  }
  if (WRITES[t.name]) {
    // Een abonnement stuurt berichten naar een adres: alleen voor een beheerder, altijd met bevestiging
    const subscribe = t.name === "create_subscription";
    assert.equal(t.level, subscribe ? "admin" : "write", `${t.name} has the wrong level`);
    assert.equal(t.confirmationRequired, subscribe ? true : "ai", `${t.name} must ask for confirmation`);
    assert.deepEqual(t.requests.map((q: any) => `${q.method} ${q.path}`), WRITES[t.name]);
    continue;
  }
  assert.equal(t.level, "read", `${t.name} must be read`);
  if (READS_WITH_POST[t.name]) {
    assert.deepEqual(t.requests.map((q: any) => `${q.method} ${q.path}`), READS_WITH_POST[t.name]);
    continue;
  }
  if (t.method) assert.equal(t.method, "GET", `${t.name} must use GET`);
  for (const q of t.requests ?? []) assert.equal(q.method, "GET", `${t.name} requests must be GET`);
}
for (const name of ["create_offer", "update_offer", "list_economic_operators", "list_delivery_profiles", "submit_product_content", "get_content_upload_report", "get_catalog_product", "get_chunk_recommendations", "get_product_ratings"]) assert.ok(manifest.scripts.some((t: any) => t.name === name), `${name} missing`);
const index = JSON.parse(readFileSync(new URL("../index.json", base), "utf8"));
assert.equal(index.adapters.find((a: any) => a.id === "bol")?.version, manifest.version);
assert.equal(manifest.scripts.find((t: any) => t.name === "get_invoice_pdf")?.audience, "api", "get_invoice_pdf is alleen voor apps");
// Volledige adressen: alleen voor apps, één bestelling tegelijk, elk klantveld gemarkeerd
const addr = manifest.tools.find((t: any) => t.name === "get_order_addresses");
assert.equal(addr.audience, "api");
assert.deepEqual(addr.privacy.lookup, ["order_id"]);
assert.deepEqual(Object.keys(addr.privacy.sensitivity), Object.keys(addr.transform.select));
for (const [k, v] of Object.entries(addr.privacy.sensitivity)) if (/^(shipping|billing)_/.test(k)) assert.equal(v, "personal", k);
