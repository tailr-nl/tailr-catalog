// Test van de Merchant Center-connector tegen een nagebootste Merchant API v1.
import assert from "node:assert/strict";
import { fails, makeCtx } from "./mock.mts";

const tools = new URL("../connectors/google-merchant-center/tools/", import.meta.url).href;
const listProducts = (await import(tools + "list_products.ts")).default;
const listIssues = (await import(tools + "list_product_issues.ts")).default;
const performance = (await import(tools + "free_listing_performance.ts")).default;

function product(offerId: string, issues: any[] = [], disapproved: string[] = []) {
  return {
    name: `accounts/123/products/nl~NL~${offerId}`,
    base64EncodedName: `b64-${offerId}`,
    offerId,
    contentLanguage: "nl",
    feedLabel: "NL",
    dataSource: "accounts/123/dataSources/1",
    productAttributes: {
      title: `Krabpaal ${offerId}`,
      link: `https://shop.example.com/${offerId}`,
      imageLink: `https://shop.example.com/${offerId}.jpg`,
      price: { amountMicros: "129950000", currencyCode: "EUR" },
      availability: "IN_STOCK",
      brand: "Krabpalen",
      gtins: ["8712345678906"],
      mpn: `MPN-${offerId}`,
    },
    productStatus: {
      destinationStatuses: [
        { reportingContext: "FREE_LISTINGS", approvedCountries: disapproved.length ? [] : ["NL"], disapprovedCountries: disapproved },
        { reportingContext: "SHOPPING_ADS", pendingCountries: ["NL"] },
      ],
      itemLevelIssues: issues,
      lastUpdateDate: "2026-12-13T08:00:00Z",
      googleExpirationDate: "2027-01-12T08:00:00Z",
    },
  };
}
const gtinIssue = { code: "invalid_gtin", severity: "DISAPPROVED", resolution: "merchant_action", attribute: "gtin", reportingContext: "FREE_LISTINGS", description: "Invalid GTIN", detail: "The GTIN check digit is wrong", documentation: "https://support.google.com/merchants/answer/6324461", applicableCountries: ["NL"] };
const gtinAds = { ...gtinIssue, reportingContext: "SHOPPING_ADS" };
const imageIssue = { code: "image_too_small", severity: "DEMOTED", attribute: "image link", reportingContext: "FREE_LISTINGS", description: "Image too small", detail: "Use at least 100x100", applicableCountries: ["NL"] };
const hint = { code: "missing_color", severity: "NOT_IMPACTED", reportingContext: "FREE_LISTINGS", description: "Missing color" };

const page1 = [product("A1", [gtinIssue, gtinAds], ["NL"]), product("A2"), product("A3", [imageIssue])];
const page2 = [product("A4", [hint]), product("A5", [gtinIssue], ["NL"])];
const routes: Record<string, any> = {
  "GET /products/v1/accounts/123/products": (r: any) =>
    r.query.pageToken === "P2" ? { products: page2 } : { products: page1, nextPageToken: "P2" },
  "GET /products/v1/accounts/999/products": { __status: 401, body: { error: { code: 401, status: "UNAUTHENTICATED", message: "GCP project with id 1 and number 2 is not registered with the merchant account." } } },
  "GET /products/v1/accounts/777/products": { __status: 403, body: { error: { code: 403, status: "PERMISSION_DENIED", message: "The caller does not have access" } } },
};

const reportCalls: any[] = [];
const calls = {
  search_reports(args: any) {
    reportCalls.push(args);
    if (args.query.startsWith("SELECT offer_id")) {
      if (!args.pageToken) {
        return {
          results: [
            { productPerformanceView: { offerId: "A1", title: "Krabpaal A1", impressions: "1000", clicks: "30" } },
            { productPerformanceView: { offerId: "A3", title: "Krabpaal A3", impressions: "400", clicks: "40" } },
          ],
          nextPageToken: "R2",
        };
      }
      // Tweede pagina, in een omhulsel { data } en met A1 nog eens
      return { data: { results: [{ productPerformanceView: { offerId: "A1", title: "Krabpaal A1", impressions: "200", clicks: "6" } }, { productPerformanceView: { offerId: "A2", title: "Krabpaal A2", impressions: "0", clicks: "0" } }] } };
    }
    return {
      results: [
        { productPerformanceView: { date: { year: 2026, month: 11, day: 2 }, impressions: "50", clicks: "1" } },
        { productPerformanceView: { date: { year: 2026, month: 11, day: 1 }, impressions: "100", clicks: "4" } },
      ],
    };
  },
};

const { ctx, requests } = makeCtx({ vars: { MERCHANT_ID: "123" }, routes, calls });

// list_products
let r: any = await listProducts({ page_size: 3 }, ctx);
assert.equal(r.account, "123");
assert.equal(r.count, 3);
assert.equal(r.next_page_token, "P2");
assert.equal(requests.at(-1)!.query.pageSize, 3);
const a1 = r.products[0];
assert.equal(a1.offer_id, "A1");
assert.equal(a1.id, "b64-A1");
assert.deepEqual(a1.price, { value: "129.95", currency: "EUR" });
assert.equal(a1.status, "disapproved");
assert.equal(a1.issue_count, 2);
assert.deepEqual(a1.gtins, ["8712345678906"]);
assert.equal(r.products[1].status, "pending");
r = await listProducts({ account: "accounts/123", page_token: "P2" }, ctx);
assert.equal(r.next_page_token, null);
assert.equal(r.count, 2);
await fails(listProducts({ account: "12/../3" }, ctx), "invalid_input");
await fails(listProducts({ page_size: 1000 }, ctx), "invalid_input");
await fails(listProducts({ account: "999" }, ctx), "source_auth_failed", /register_gcp_project/);
await fails(listProducts({ account: "777" }, ctx), "source_auth_failed", /Read only/);
await fails(listProducts({}, makeCtx({ routes }).ctx), "invalid_input", /list_accounts/);

// list_product_issues
r = await listIssues({}, ctx);
assert.equal(r.scanned, 5);
assert.equal(r.complete, true);
assert.equal(r.products_with_issues, 3);
assert.deepEqual(r.products.map((p: any) => p.offer_id), ["A1", "A5", "A3"]);
assert.equal(r.products[0].issues[0].detail, "The GTIN check digit is wrong");
assert.equal(r.products[0].issues[0].attribute, "gtin");
// invalid_gtin telt één keer per product, ook al geldt hij voor twee bestemmingen
assert.deepEqual(r.by_issue[0], { code: "invalid_gtin", severity: "DISAPPROVED", description: "Invalid GTIN", products: 2 });
r = await listIssues({ severity: "disapproved", reporting_context: "free_listings" }, ctx);
assert.deepEqual(r.products.map((p: any) => p.offer_id), ["A1", "A5"]);
assert.equal(r.products[0].issues.length, 1);
r = await listIssues({ severity: "all", limit: 1 }, ctx);
assert.equal(r.products_with_issues, 4);
assert.equal(r.products.length, 1);
assert.equal(r.truncated, true);
r = await listIssues({ max_products: 3 }, ctx);
assert.equal(r.complete, false);
assert.equal(r.scanned, 3);
assert.match(r.hint, /max_products/);
await fails(listIssues({ severity: "erg" }, ctx), "invalid_input");
await fails(listIssues({ reporting_context: "FREE LISTINGS'" }, ctx), "invalid_input");

// free_listing_performance
r = await performance({ start_date: "2026-11-01", end_date: "2026-11-30" }, ctx);
assert.equal(reportCalls[0].query, "SELECT offer_id, title, impressions, clicks FROM product_performance_view WHERE date BETWEEN '2026-11-01' AND '2026-11-30' AND marketing_method = 'ORGANIC'");
assert.equal(reportCalls[0].account, "123");
assert.equal(reportCalls[1].pageToken, "R2");
assert.deepEqual(r.totals, { impressions: 1600, clicks: 76, ctr: 0.0475 });
assert.deepEqual(r.rows[0], { offer_id: "A3", title: "Krabpaal A3", impressions: 400, clicks: 40, ctr: 0.1 });
assert.deepEqual(r.rows[1], { offer_id: "A1", title: "Krabpaal A1", impressions: 1200, clicks: 36, ctr: 0.03 });
assert.equal(r.rows[2].ctr, null);
assert.equal(r.complete, true);
reportCalls.length = 0;
r = await performance({ start_date: "2026-11-01", end_date: "2026-11-30", group_by: "date", offer_ids: ["A1", "A3"] }, ctx);
assert.match(reportCalls[0].query, /^SELECT date, impressions, clicks .* AND offer_id IN \('A1', 'A3'\)$/);
assert.deepEqual(r.rows.map((x: any) => x.date), ["2026-11-01", "2026-11-02"]);
assert.deepEqual(r.totals, { impressions: 150, clicks: 5, ctr: 0.0333 });
r = await performance({ start_date: "2026-11-01", end_date: "2026-11-30", group_by: "total" }, ctx);
assert.equal(r.rows, undefined);
assert.equal(r.totals.clicks, 5);
r = await performance({ start_date: "2026-11-01", end_date: "2026-11-30", max_rows: 2 }, ctx);
assert.equal(r.complete, false);
// Invoer die de query zou kunnen veranderen wordt geweigerd, voordat er iets wordt opgevraagd
reportCalls.length = 0;
await fails(performance({ start_date: "2026-11-01", end_date: "2026-11-30", offer_ids: ["A1' OR '1'='1"] }, ctx), "invalid_input");
await fails(performance({ start_date: "2026-11-01' OR date > '2000-01-01", end_date: "2026-11-30" }, ctx), "invalid_input");
await fails(performance({ start_date: "2026-12-01", end_date: "2026-11-30" }, ctx), "invalid_input");
await fails(performance({ start_date: "2026-11-01", end_date: "2026-11-30", group_by: "week" }, ctx), "invalid_input");
await fails(performance({ start_date: "2026-11-01", end_date: "2026-11-30", account: "1 2" }, ctx), "invalid_input");
assert.equal(reportCalls.length, 0);
