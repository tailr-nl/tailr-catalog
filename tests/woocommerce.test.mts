// Test van get_product van de WooCommerce-connector tegen een nagebootste REST API v3.
// Alle namen, ids en waarden zijn verzonnen.
import assert from "node:assert/strict";
import { fails, makeCtx } from "./mock.mts";

const tools = new URL("../connectors/woocommerce/tools/", import.meta.url).href;
const getProduct = (await import(tools + "get_product.ts")).default;

const names = [
  { id: 11, name: "Krabpaal Eik Groot", status: "publish" },
  { id: 12, name: "Krabpaal Eik XL", status: "publish" },
  { id: 21, name: "Kussen", status: "publish" },
  { id: 31, name: "Krabplank", status: "publish" },
  { id: 41, name: "Krabpaal Beuk", status: "publish" },
  { id: 51, name: "Krabpaal Eik (bol)", status: "private" },
];

function product(meta: { key: string; value: unknown }[], extra: Record<string, unknown> = {}) {
  return {
    id: 10,
    name: "Krabpaal Eik",
    sku: "KP-EIK",
    price: "129.00",
    upsell_ids: [11, 12],
    cross_sell_ids: [21],
    related_ids: [99],
    global_unique_id: "8712345678906",
    brands: [{ id: 5, name: "Krabpalen van Hout", slug: "kph" }],
    _links: { self: [] },
    meta_data: meta.map((m, i) => ({ id: i + 1, ...m })),
    ...extra,
  };
}

const fullMeta = [
  { key: "_product_subtitle", value: "Massief eiken, handgemaakt" },
  { key: "_kph_specs_order", value: ["hoogte", "breedte", "gewicht"] },
  { key: "_kph_specs_dimension_label", value: "Afmetingen (h x b x d)" },
  { key: "_kph_specs_note", value: "Maten bij benadering." },
  { key: "_wcvu_extra_product_ids", value: ["31"] },
  { key: "_wcvu_similar_product_ids", value: "41, 12" },
  { key: "_kph_default_maker", value: "Maker A" },
  { key: "_kph_maker_fee_type", value: "percentage" },
  { key: "_kph_maker_fee_value", value: "20" },
  { key: "_kph_mapped_to_product", value: "51" },
  { key: "_wc_gla_brand", value: "Krabpalen van Hout" },
  { key: "_wc_gla_condition", value: "new" },
  { key: "_wc_gla_material", value: "Eikenhout" },
  { key: "_wc_gla_sizeSystem", value: "EU" },
  { key: "_wc_gla_color", value: "" },
  { key: "_wc_gla_visibility", value: "dont-sync-and-show" },
  { key: "_wc_gla_sync_status", value: "not-synced" },
  { key: "_wc_gla_mc_status", value: "not_synced" },
  { key: "_wc_gla_errors", value: ["fout"] },
  { key: "_wc_gla_google_ids", value: { nl: "online:nl:NL:gla_10" } },
  { key: "bol_ean", value: "should not appear" },
  { key: "rank_math_internal_links_processed", value: "1" },
  { key: "_some_api_secret", value: "sk_live_should_not_appear" },
];

// Alles erbij
{
  const { ctx, requests } = makeCtx({
    routes: {
      "GET /products/10": product(fullMeta),
      "GET /products": (req: any) => names.filter((n) => String(req.query.include).split(",").includes(String(n.id))),
    },
  });
  const r = await getProduct({ id: 10 }, ctx);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1].query.include.split(",").map(Number).sort((a: number, b: number) => a - b), [11, 12, 21, 31, 41, 51]);
  assert.equal(requests[1].query._fields, "id,name,status");

  assert.equal(r.id, 10);
  assert.equal(r.name, "Krabpaal Eik");
  assert.equal(r.price, "129.00");
  for (const gone of ["_links", "meta_data", "related_ids"]) assert.equal(gone in r, false, gone);

  assert.deepEqual(r.upsell_ids, [
    { id: 11, name: "Krabpaal Eik Groot", status: "publish" },
    { id: 12, name: "Krabpaal Eik XL", status: "publish" },
  ]);
  assert.deepEqual(r.cross_sell_ids, [{ id: 21, name: "Kussen", status: "publish" }]);
  assert.equal(r.global_unique_id, "8712345678906");
  assert.deepEqual(r.brands, [{ id: 5, name: "Krabpalen van Hout", slug: "kph" }]);
  assert.equal(r.subtitle, "Massief eiken, handgemaakt");
  assert.deepEqual(r.specs, { order: ["hoogte", "breedte", "gewicht"], dimension_label: "Afmetingen (h x b x d)", note: "Maten bij benadering." });
  assert.deepEqual(r.visual_upsells, {
    extras: [{ id: 31, name: "Krabplank", status: "publish" }],
    alternatives: [
      { id: 41, name: "Krabpaal Beuk", status: "publish" },
      { id: 12, name: "Krabpaal Eik XL", status: "publish" },
    ],
  });
  assert.deepEqual(r.maker, { default_maker: "Maker A", fee_type: "percentage", fee_value: "20" });
  assert.deepEqual(r.mapped_to_product, { id: 51, name: "Krabpaal Eik (bol)", status: "private" });
  assert.deepEqual(r.google, {
    attributes: { brand: "Krabpalen van Hout", condition: "new", material: "Eikenhout", size_system: "EU" },
    visibility: "dont-sync-and-show",
    sync_status: "not-synced",
    mc_status: "not_synced",
  });
  assert.equal(r.toelichting, undefined);

  const text = JSON.stringify(r);
  for (const leak of ["bol_ean", "should not appear", "rank_math", "sk_live", "_wc_gla_", "online:nl", "fout"]) assert.equal(text.includes(leak), false, leak);
}

// Een andere shop zonder die plug-ins en zonder koppelingen: geen extra verzoek, geen plug-invelden
{
  const { ctx, requests } = makeCtx({
    routes: {
      "GET /products/10": product([{ key: "_other_plugin", value: "x" }], { upsell_ids: [], cross_sell_ids: [], brands: undefined, global_unique_id: undefined }),
    },
  });
  const r = await getProduct({ id: 10 }, ctx);
  assert.equal(requests.length, 1);
  assert.deepEqual(r.upsell_ids, []);
  assert.deepEqual(r.cross_sell_ids, []);
  assert.deepEqual(r.brands, []);
  assert.equal(r.global_unique_id, null);
  for (const absent of ["subtitle", "specs", "visual_upsells", "maker", "mapped_to_product", "google", "_other_plugin"]) assert.equal(absent in r, false, absent);
}

// Namen ophalen mislukt: ids blijven, met toelichting
{
  const { ctx } = makeCtx({
    routes: {
      "GET /products/10": product([{ key: "_wcvu_extra_product_ids", value: "[31]" }]),
      "GET /products": { __status: 500 },
    },
  });
  const r = await getProduct({ id: 10 }, ctx);
  assert.deepEqual(r.upsell_ids, [
    { id: 11, name: null, status: null },
    { id: 12, name: null, status: null },
  ]);
  assert.deepEqual(r.visual_upsells, { extras: [{ id: 31, name: null, status: null }], alternatives: [] });
  assert.match(r.toelichting, /could not be fetched/);
}

// Onbekend product en foute invoer
{
  const { ctx } = makeCtx({ routes: {} });
  await fails(getProduct({ id: 404 }, ctx), "not_found");
  await fails(getProduct({ id: "10" }, ctx), "invalid_input");
}

// ---- update_product_content ----
const updateProductContent = (await import(tools + "update_product_content.ts")).default;

function saved(req: any, before: Record<string, any> = {}) {
  const meta = [
    { id: 1, key: "bol_ean", value: "8712345678906" },
    { id: 2, key: "_product_subtitle", value: "Oude ondertitel" },
    ...(req.body.meta_data ?? []).map((m: any, i: number) => ({ id: 10 + i, ...m })),
  ];
  return {
    id: 10,
    name: "Krabpaal Eik",
    description: "<p>Oud</p>",
    short_description: "<p>Kort oud</p>",
    price: "129.00",
    date_modified: "2026-12-15T13:00:00",
    meta_data: meta,
    ...before,
    ...("name" in req.body ? { name: req.body.name } : {}),
    ...("description" in req.body ? { description: req.body.description } : {}),
    ...("short_description" in req.body ? { short_description: req.body.short_description } : {}),
  };
}

// Alle teksten: één verzoek met alleen deze velden en alleen de ondertitel als meta
{
  const { ctx, requests } = makeCtx({ routes: { "POST /products/10": (req: any) => saved(req) } });
  const r = await updateProductContent(
    { id: 10, name: "Krabpaal Eik Nieuw", description: "<p>Nieuw</p>", short_description: "<p>Kort</p>", subtitle: "Massief eiken" },
    ctx,
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].path, "/products/10");
  assert.deepEqual(requests[0].body, {
    name: "Krabpaal Eik Nieuw",
    description: "<p>Nieuw</p>",
    short_description: "<p>Kort</p>",
    meta_data: [{ key: "_product_subtitle", value: "Massief eiken" }],
  });
  assert.deepEqual(r, {
    id: 10,
    name: "Krabpaal Eik Nieuw",
    description: "<p>Nieuw</p>",
    short_description: "<p>Kort</p>",
    subtitle: "Massief eiken",
    date_modified: "2026-12-15T13:00:00",
  });
}

// Eén veld: de rest gaat niet mee; geen meta zonder subtitle; antwoord toont de huidige stand
{
  const { ctx, requests } = makeCtx({ routes: { "POST /products/10": (req: any) => saved(req) } });
  const r = await updateProductContent({ id: 10, short_description: "" }, ctx);
  assert.deepEqual(requests[0].body, { short_description: "" });
  assert.equal(r.short_description, "");
  assert.equal(r.name, "Krabpaal Eik");
  assert.equal(r.description, "<p>Oud</p>");
  assert.equal(r.subtitle, "Oude ondertitel");
  assert.equal(JSON.stringify(r).includes("bol_"), false);
  assert.deepEqual(Object.keys(r), ["id", "name", "description", "short_description", "subtitle", "date_modified"]);
}

// Ondertitel leegmaken; null-velden tellen als weglaten
{
  const { ctx, requests } = makeCtx({ routes: { "POST /products/10": (req: any) => saved(req) } });
  const r = await updateProductContent({ id: 10, subtitle: "", name: null }, ctx);
  assert.deepEqual(requests[0].body, { meta_data: [{ key: "_product_subtitle", value: "" }] });
  assert.equal(r.subtitle, "");
}

// Product zonder ondertitel: subtitle null
{
  const { ctx } = makeCtx({ routes: { "POST /products/10": (req: any) => ({ ...saved(req), meta_data: [] }) } });
  const r = await updateProductContent({ id: 10, name: "X" }, ctx);
  assert.equal(r.subtitle, null);
}

// Onbekend product (WooCommerce geeft 400 met invalid_id) en foute invoer, zonder verzoek
{
  const { ctx } = makeCtx({
    routes: { "POST /products/404": { __status: 400, body: { code: "woocommerce_rest_product_invalid_id", message: "Ongeldig ID." } } },
  });
  await fails(updateProductContent({ id: 404, name: "X" }, ctx), "not_found");
  await fails(updateProductContent({ id: 405, name: "X" }, ctx), "not_found");

  const { ctx: c2, requests } = makeCtx({ routes: {} });
  await fails(updateProductContent({ id: "10", name: "X" }, c2), "invalid_input");
  await fails(updateProductContent({ id: 10 }, c2), "invalid_input", /Nothing to change/);
  await fails(updateProductContent({ id: 10, name: "  " }, c2), "invalid_input", /name cannot be empty/);
  await fails(updateProductContent({ id: 10, description: 5 }, c2), "invalid_input");
  await fails(updateProductContent({ id: 10, subtitle: "x".repeat(501) }, c2), "invalid_input", /too long/);
  await fails(updateProductContent({ id: 10, meta_data: [{ key: "bol_ean", value: "1" }] }, c2), "invalid_input", /Nothing to change/);
  assert.equal(requests.length, 0);
}

// ---- set_product_identifiers en list_brands ----
const setIds = (await import(tools + "set_product_identifiers.ts")).default;
const { validGtin } = await import(tools + "set_product_identifiers.ts");
const listBrands = (await import(tools + "list_brands.ts")).default;

const BRANDS = [
  { id: 5, name: "Krabpalen van Hout", slug: "kph", count: 12 },
  { id: 6, name: "Kat &amp; Co", slug: "kat-co", count: 0 },
  { id: 7, name: "Eikenhof", slug: "eikenhof", count: 3 },
];
const brandSearch = (req: any) => {
  const s = String(req.query?.search ?? "").toLowerCase();
  return BRANDS.filter((b) => !s || b.name.toLowerCase().includes(s) || b.slug.includes(s));
};
function savedIds(req: any, extra: Record<string, any> = {}) {
  const all = [...BRANDS, { id: 9, name: "Nieuw Merk", slug: "nieuw-merk" }];
  return {
    id: 10,
    name: "Krabpaal Eik",
    global_unique_id: "global_unique_id" in req.body ? req.body.global_unique_id : "4006381333931",
    brands: ("brands" in req.body ? req.body.brands : [{ id: 5 }]).map((ref: any) => {
      // Zoals het REST-schema van WooCommerce: elk merk een object met id; een los getal geeft 400.
      if (typeof ref !== "object") throw Object.assign(new Error("brands[0] is not of type object."), { status: 400, data: { code: "rest_invalid_param" } });
      const b = all.find((x) => x.id === ref.id)!;
      return { id: b.id, name: b.name, slug: b.slug };
    }),
    date_modified: "2026-12-15T14:00:00",
    meta_data: [{ id: 1, key: "bol_ean", value: "x" }],
    ...extra,
  };
}

// GS1-controlecijfer
assert.equal(validGtin("4006381333931"), true); // EAN-13
assert.equal(validGtin("96385074"), true); // EAN-8
assert.equal(validGtin("036000291452"), true); // UPC-A
assert.equal(validGtin("10614141000415"), true); // GTIN-14
assert.equal(validGtin("4006381333932"), false);
assert.equal(validGtin("400638133393"), false);

// GTIN en merk op naam: merk opzoeken, dan één POST met alleen deze twee velden
{
  const { ctx, requests } = makeCtx({
    routes: { "GET /products/brands": brandSearch, "POST /products/10": (req: any) => savedIds(req) },
  });
  const r = await setIds({ id: 10, gtin: " 4006381333931 ", brand: "krabpalen VAN hout" }, ctx);
  assert.deepEqual(
    requests.map((q) => `${q.method} ${q.path}`),
    ["GET /products/brands", "POST /products/10"],
  );
  assert.equal(requests[0].query.search, "krabpalen VAN hout");
  assert.deepEqual(requests[1].body, { global_unique_id: "4006381333931", brands: [{ id: 5 }] });
  assert.deepEqual(r, {
    id: 10,
    gtin: "4006381333931",
    brands: [{ id: 5, name: "Krabpalen van Hout", slug: "kph" }],
    date_modified: "2026-12-15T14:00:00",
  });
  assert.equal(JSON.stringify(r).includes("bol_"), false);
}

// Alleen GTIN: geen merkverzoek, merken blijven staan; "" maakt leeg en geeft gtin null
{
  const { ctx, requests } = makeCtx({ routes: { "POST /products/10": (req: any) => savedIds(req) } });
  const r = await setIds({ id: 10, gtin: "96385074" }, ctx);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].body, { global_unique_id: "96385074" });
  assert.equal(r.gtin, "96385074");
  assert.deepEqual(r.brands.map((b: any) => b.id), [5]);
  const r2 = await setIds({ id: 10, gtin: "" }, ctx);
  assert.deepEqual(requests[1].body, { global_unique_id: "" });
  assert.equal(r2.gtin, null);
}

// Merk op id (getal of cijfers als tekst): eerst controleren dat het bestaat; HTML-entiteiten worden tekst
{
  const { ctx, requests } = makeCtx({
    routes: {
      "GET /products/brands/6": BRANDS[1],
      "POST /products/10": (req: any) => savedIds(req),
    },
  });
  const r = await setIds({ id: 10, brand: 6 }, ctx);
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/brands/6", "POST /products/10"]);
  assert.deepEqual(requests[1].body, { brands: [{ id: 6 }] });
  assert.deepEqual(r.brands, [{ id: 6, name: "Kat & Co", slug: "kat-co" }]);
  await setIds({ id: 10, brand: " 6 " }, ctx);
  assert.deepEqual(requests[3].body, { brands: [{ id: 6 }] });
  await fails(setIds({ id: 10, brand: 8 }, ctx), "not_found", /No brand with id 8/);
}

// Merknaam met & en op slug
{
  const { ctx, requests } = makeCtx({
    routes: { "GET /products/brands": brandSearch, "POST /products/10": (req: any) => savedIds(req) },
  });
  await setIds({ id: 10, brand: "Kat & Co" }, ctx);
  assert.deepEqual(requests.at(-1)!.body, { brands: [{ id: 6 }] });
  await setIds({ id: 10, brand: "eikenhof" }, ctx);
  assert.deepEqual(requests.at(-1)!.body, { brands: [{ id: 7 }] });
}

// Merk weghalen
{
  const { ctx, requests } = makeCtx({ routes: { "POST /products/10": (req: any) => savedIds(req) } });
  const r = await setIds({ id: 10, brand: "" }, ctx);
  assert.deepEqual(requests[0].body, { brands: [] });
  assert.deepEqual(r.brands, []);
}

// Onbekend merk: zonder create_brand not_found en niets geschreven; met create_brand eerst aanmaken
{
  const { ctx, requests } = makeCtx({
    routes: {
      "GET /products/brands": brandSearch,
      "POST /products/brands": (req: any) => ({ id: 9, name: req.body.name, slug: "nieuw-merk" }),
      "POST /products/10": (req: any) => savedIds(req),
    },
  });
  await fails(setIds({ id: 10, gtin: "4006381333931", brand: "Nieuw Merk" }, ctx), "not_found", /create_brand: true/);
  assert.equal(requests.some((q) => q.method === "POST"), false);
  // Eerst zoeken op de naam, dan de hele lijst (WordPress bewaart & als &amp;)
  assert.deepEqual(requests.map((q) => q.query?.search ?? null), ["Nieuw Merk", null]);
  const r = await setIds({ id: 10, brand: "Nieuw Merk", create_brand: true }, ctx);
  assert.deepEqual(
    requests.slice(2).map((q) => `${q.method} ${q.path}`),
    ["GET /products/brands", "GET /products/brands", "POST /products/brands", "POST /products/10"],
  );
  assert.deepEqual(requests[4].body, { name: "Nieuw Merk" });
  assert.deepEqual(requests[5].body, { brands: [{ id: 9 }] });
  assert.deepEqual(r.brands, [{ id: 9, name: "Nieuw Merk", slug: "nieuw-merk" }]);
}

// Bestaand merk met create_brand: niet opnieuw aanmaken
{
  const { ctx, requests } = makeCtx({
    routes: { "GET /products/brands": brandSearch, "POST /products/10": (req: any) => savedIds(req) },
  });
  await setIds({ id: 10, brand: "Eikenhof", create_brand: true }, ctx);
  assert.equal(requests.some((q) => q.path === "/products/brands" && q.method === "POST"), false);
}

// Twee merken met dezelfde naam: vraag om het id
{
  const { ctx } = makeCtx({
    routes: { "GET /products/brands": [{ id: 7, name: "Eikenhof", slug: "eikenhof" }, { id: 8, name: "Eikenhof", slug: "eikenhof-2" }] },
  });
  await fails(setIds({ id: 10, brand: "Eikenhof" }, ctx), "invalid_input", /id 7.*id 8/);
}

// De winkel weigert een dubbele GTIN; onbekend product; shop zonder merken; merk niet overgenomen
{
  const { ctx } = makeCtx({
    routes: {
      "POST /products/10": { __status: 400, body: { code: "product_invalid_global_unique_id", message: "Invalid or duplicated GTIN" } },
      "POST /products/404": { __status: 400, body: { code: "woocommerce_rest_product_invalid_id", message: "Ongeldig ID." } },
    },
  });
  await fails(setIds({ id: 10, gtin: "4006381333931" }, ctx), "conflict", /Nothing was changed/);
  await fails(setIds({ id: 404, gtin: "4006381333931" }, ctx), "not_found");
  await fails(setIds({ id: 10, brand: "Kph" }, ctx), "not_found", /no product brands/);

  const { ctx: c2 } = makeCtx({
    routes: { "GET /products/brands": brandSearch, "POST /products/10": (req: any) => savedIds({ body: {} }) },
  });
  await fails(setIds({ id: 10, brand: "Eikenhof" }, c2), "source_error", /did not apply the brand/);
  const { ctx: c3 } = makeCtx({ routes: { "POST /products/10": { id: 10, name: "Oud" } } });
  await fails(setIds({ id: 10, gtin: "4006381333931" }, c3), "source_error", /global_unique_id/);
}

// Foute invoer: niets naar de winkel
{
  const { ctx, requests } = makeCtx({ routes: {} });
  await fails(setIds({ id: "10", gtin: "4006381333931" }, ctx), "invalid_input");
  await fails(setIds({ id: 10 }, ctx), "invalid_input", /Nothing to change/);
  await fails(setIds({ id: 10, gtin: 4006381333931 }, ctx), "invalid_input");
  await fails(setIds({ id: 10, gtin: "4006381333932" }, ctx), "invalid_input", /check digit/);
  await fails(setIds({ id: 10, gtin: "40063813339" }, ctx), "invalid_input", /8, 12, 13 or 14/);
  await fails(setIds({ id: 10, gtin: "4006-381333931" }, ctx), "invalid_input", /only contain digits/);
  await fails(setIds({ id: 10, brand: true }, ctx), "invalid_input");
  await fails(setIds({ id: 10, brand: 5, create_brand: true }, ctx), "invalid_input", /create_brand/);
  await fails(setIds({ id: 10, brand: "X", create_brand: "ja" }, ctx), "invalid_input");
  await fails(setIds({ id: 10, global_unique_id: "4006381333931", name: "X" }, ctx), "invalid_input", /Nothing to change/);
  assert.equal(requests.length, 0);
}

// list_brands: alle merken, bladzijden, zoeken; shop zonder merken
{
  const { ctx, requests } = makeCtx({ routes: { "GET /products/brands": brandSearch } });
  const r = await listBrands({}, ctx);
  assert.equal(r.complete, true);
  assert.deepEqual(r.brands[0], { id: 5, name: "Krabpalen van Hout", slug: "kph", count: 12 });
  assert.equal(r.brands.length, 3);
  assert.equal(requests[0].query.per_page, 100);
  assert.equal("search" in requests[0].query, false);
  const r2 = await listBrands({ search: " eiken " }, ctx);
  assert.equal(requests[1].query.search, "eiken");
  assert.deepEqual(r2.brands.map((b: any) => b.id), [7]);

  const many = Array.from({ length: 100 }, (_, i) => ({ id: i + 100, name: `M${i}`, slug: `m${i}`, count: 1 }));
  const { ctx: c2, requests: q2 } = makeCtx({
    routes: { "GET /products/brands": (req: any) => (req.query.page === 1 ? many : [{ id: 1, name: "Z", slug: "z", count: 0 }]) },
  });
  const r3 = await listBrands({}, c2);
  assert.equal(q2.length, 2);
  assert.equal(r3.brands.length, 101);
  assert.equal(r3.complete, true);

  const { ctx: c3 } = makeCtx({ routes: {} });
  await fails(listBrands({}, c3), "not_found", /no product brands/);
  await fails(listBrands({ search: 5 }, c3), "invalid_input");
}

// ---- list_product_reviews ----
const listReviews = (await import(tools + "list_product_reviews.ts")).default;
const { plainText } = await import(tools + "list_product_reviews.ts");

const rawReviews = [
  {
    id: 501,
    date_created: "2026-12-01T10:00:00",
    date_created_gmt: "2026-12-01T09:00:00",
    product_id: 199,
    product_name: "Kattenbak ombouw Pers",
    product_permalink: "https://shop.example/product/pers/",
    status: "approved",
    reviewer: "Anna de Vries",
    reviewer_email: "anna@example.com",
    review: "<p>Prachtig gemaakt &amp; stevig.</p>\n<p>Onze kat&#039;s favoriet!</p>",
    rating: 5,
    verified: true,
    reviewer_avatar_urls: { "24": "https://secure.gravatar.com/avatar/x" },
    _links: {},
  },
  { id: 502, date_created: "2026-11-20T08:00:00", product_id: 205, status: "approved", reviewer: "B", reviewer_email: "b@example.com", review: "Goed<br>verpakt", rating: 4, verified: false },
];

// Standaard: approved, 20 per pagina; nooit naam, e-mail of avatar; tekst zonder HTML; totaal uit de kop
{
  const { ctx, requests } = makeCtx({
    routes: { "GET /products/reviews": { __headers: { "x-wp-total": "23", "x-wp-totalpages": "2" }, data: rawReviews } },
  });
  const r = await listReviews({ product: [199, 205, 199] }, ctx);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].query, { product: "199,205", status: "approved", per_page: 20, page: 1, orderby: "date_gmt", order: "desc" });
  assert.deepEqual(r.reviews[0], {
    id: 501,
    product_id: 199,
    product_name: "Kattenbak ombouw Pers",
    rating: 5,
    review: "Prachtig gemaakt & stevig.\n\nOnze kat's favoriet!",
    date_created: "2026-12-01T10:00:00",
    verified: true,
    status: "approved",
  });
  assert.equal(r.reviews[1].review, "Goed\nverpakt");
  assert.equal(r.reviews[1].verified, false);
  assert.equal(r.reviews[1].product_name, null);
  const text = JSON.stringify(r);
  assert.doesNotMatch(text, /Anna|example\.com|gravatar|reviewer/);
  assert.equal(r.total, 23);
  assert.equal(r.total_pages, 2);
  assert.equal(r.complete, false);
  assert.equal(r.page, 1);
  assert.equal(r.per_page, 20);
}

// Eén product als getal, eigen status en pagina; laatste pagina = compleet; zonder kop total null
{
  const { ctx, requests } = makeCtx({ routes: { "GET /products/reviews": { __headers: { "X-WP-Total": "3", "X-WP-TotalPages": "1" }, data: [rawReviews[1]] } } });
  const r = await listReviews({ product: 205, status: "hold", per_page: 5, page: 1 }, ctx);
  assert.equal(requests[0].query.product, "205");
  assert.equal(requests[0].query.status, "hold");
  assert.equal(r.complete, true);
  const { ctx: c2, requests: q2 } = makeCtx({ routes: { "GET /products/reviews": [] } });
  const r2 = await listReviews({}, c2);
  assert.equal(q2[0].query.product, undefined);
  assert.deepEqual(r2, { reviews: [], total: null, total_pages: null, page: 1, per_page: 20, complete: true });
}

// Ongeldige invoer: niets gevraagd
{
  const { ctx, requests } = makeCtx({ routes: {} });
  await fails(listReviews({ product: "199" }, ctx), "invalid_input");
  await fails(listReviews({ product: [] }, ctx), "invalid_input");
  await fails(listReviews({ product: [1.5] }, ctx), "invalid_input", /product\[0\]/);
  await fails(listReviews({ product: Array.from({ length: 101 }, (_, i) => i + 1) }, ctx), "invalid_input");
  await fails(listReviews({ status: "pending" }, ctx), "invalid_input");
  await fails(listReviews({ per_page: 101 }, ctx), "invalid_input");
  await fails(listReviews({ page: 0 }, ctx), "invalid_input");
  assert.equal(requests.length, 0);
}

// HTML naar tekst
assert.equal(plainText("<b>Top</b> &lt;3 &#x1F431; <script>x</script>"), "Top <3 🐱 x");
assert.equal(plainText(null), "");
assert.equal(plainText("&#0; &bogus;"), "&#0; &bogus;");

// ---- get_product: foto's met afmetingen ----
{
  const images = [
    { id: 701, src: "https://shop.example/a.jpg", name: "a", alt: "Wooden structure", srcset: "", sizes: "" },
    { id: 702, src: "https://shop.example/b.png", name: "b", alt: "", srcset: "", sizes: "" },
  ];
  const { ctx, requests } = makeCtx({
    routes: {
      "GET /products/10": product([], { upsell_ids: [], cross_sell_ids: [], images }),
      "GET /kph/productfotos": {
        product_id: 10,
        fotos: [
          { id: 701, rol: "hoofdfoto", src: "https://shop.example/a.jpg", alt: "Wooden structure", breedte: 2400, hoogte: 1800, mime_type: "image/jpeg", bestandsgrootte: 512000 },
          { id: 702, rol: "galerij", breedte: 0, hoogte: "800", mime_type: "nonsense", bestandsgrootte: null },
        ],
      },
    },
  });
  const r = await getProduct({ id: 10 }, ctx);
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/10", "GET /kph/productfotos"]);
  assert.deepEqual(requests[1].query, { product_id: 10 });
  assert.deepEqual(r.images[0], { ...images[0], width: 2400, height: 1800, mime_type: "image/jpeg", filesize: 512000 });
  assert.deepEqual(r.images[1], { ...images[1], width: null, height: null, mime_type: null, filesize: null });
  assert.equal(r.toelichting, undefined);

  // Zonder de plug-in: velden null, met toelichting; de rest van het product blijft
  const { ctx: c2 } = makeCtx({ routes: { "GET /products/10": product([], { upsell_ids: [], cross_sell_ids: [], images }) } });
  const r2 = await getProduct({ id: 10 }, c2);
  assert.equal(r2.images.length, 2);
  assert.equal(r2.images[0].width, null);
  assert.equal(r2.name, "Krabpaal Eik");
  assert.match(r2.toelichting, /kph\/productfotos/);

  // Zonder foto's: geen extra verzoek
  const { ctx: c3, requests: q3 } = makeCtx({ routes: { "GET /products/10": product([], { upsell_ids: [], cross_sell_ids: [], images: [] }) } });
  await getProduct({ id: 10 }, c3);
  assert.equal(q3.length, 1);
}

// ---- update_product_image_alt ----
const updateAlt = (await import(tools + "update_product_image_alt.ts")).default;

function photoShop() {
  const images = [
    { id: 701, src: "https://shop.example/a.jpg", name: "a", alt: "Wooden structure with blue fabric top" },
    { id: 702, src: "https://shop.example/b.jpg", name: "b", alt: "" },
    { id: 703, src: "https://shop.example/c.jpg", name: "c", alt: "Zijkant" },
  ];
  const routes = {
    "GET /products/199": () => ({ id: 199, images: images.map((i) => ({ ...i })) }),
    "POST /kph/productfotos": (req: any) => {
      for (const f of req.body.fotos) {
        const img = images.find((i) => i.id === f.id);
        if (!img) return { __status: 400, message: "Bijlage hoort niet bij dit product" };
        img.alt = f.alt;
      }
      return { product_id: 199, fotos: [] };
    },
  };
  return { images, routes };
}

// Alleen de alt-tekst, via de plug-in-route; nooit PUT of POST /products/<id>; antwoord = stand daarna
{
  const { routes } = photoShop();
  const { ctx, requests } = makeCtx({ routes });
  const r = await updateAlt({ id: 199, images: [{ id: 701, alt: "  Kattenbakombouw Pers van eikenhout met blauw kussen  " }, { id: 702, alt: "Voorkant" }] }, ctx);
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/199", "POST /kph/productfotos", "GET /products/199"]);
  assert.deepEqual(requests[1].body, {
    product_id: 199,
    fotos: [
      { id: 701, alt: "Kattenbakombouw Pers van eikenhout met blauw kussen" },
      { id: 702, alt: "Voorkant" },
    ],
  });
  assert.ok(!requests.some((q) => q.path.startsWith("/products/") && q.method !== "GET"));
  assert.deepEqual(r, {
    id: 199,
    images: [
      { id: 701, src: "https://shop.example/a.jpg", alt: "Kattenbakombouw Pers van eikenhout met blauw kussen" },
      { id: 702, src: "https://shop.example/b.jpg", alt: "Voorkant" },
      { id: 703, src: "https://shop.example/c.jpg", alt: "Zijkant" },
    ],
    updated: [701, 702],
  });
}

// Een foto van een ander product: fout en niets geschreven
{
  const { routes, images } = photoShop();
  const { ctx, requests } = makeCtx({ routes });
  await fails(updateAlt({ id: 199, images: [{ id: 701, alt: "Nieuw" }, { id: 999, alt: "Ander" }] }, ctx), "invalid_input", /999 does not belong to product 199.*nothing was written/);
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/199"]);
  assert.equal(images[0].alt, "Wooden structure with blue fabric top");
}

// Onbekend product; shop zonder de plug-in-route; weigering van de route
{
  const { ctx } = makeCtx({ routes: {} });
  await fails(updateAlt({ id: 5, images: [{ id: 1, alt: "x" }] }, ctx), "not_found", /No product with id 5/);
  const { routes } = photoShop();
  const { ctx: c2 } = makeCtx({ routes: { "GET /products/199": routes["GET /products/199"] } });
  await fails(updateAlt({ id: 199, images: [{ id: 701, alt: "x" }] }, c2), "not_found", /kph\/productfotos.*nothing was written/);
  const { ctx: c3 } = makeCtx({ routes: { "GET /products/199": routes["GET /products/199"], "POST /kph/productfotos": { __status: 400, message: "Alt-tekst te lang" } } });
  await fails(updateAlt({ id: 199, images: [{ id: 701, alt: "x" }] }, c3), "invalid_input", /Alt-tekst te lang/);
}

// Ongeldige invoer: niets gevraagd
{
  const { ctx, requests } = makeCtx({ routes: {} });
  await fails(updateAlt({ images: [{ id: 1, alt: "x" }] }, ctx), "invalid_input", /^id/);
  await fails(updateAlt({ id: 199 }, ctx), "invalid_input", /images/);
  await fails(updateAlt({ id: 199, images: [] }, ctx), "invalid_input");
  await fails(updateAlt({ id: 199, images: ["701"] }, ctx), "invalid_input", /images\[0\]/);
  await fails(updateAlt({ id: 199, images: [{ id: 701 }] }, ctx), "invalid_input", /alt must be text/);
  await fails(updateAlt({ id: 199, images: [{ id: 701, alt: "a\nb" }] }, ctx), "invalid_input", /single line/);
  await fails(updateAlt({ id: 199, images: [{ id: 701, alt: "x".repeat(301) }] }, ctx), "invalid_input", /at most 300/);
  await fails(updateAlt({ id: 199, images: [{ id: 701, alt: "a" }, { id: 701, alt: "b" }] }, ctx), "invalid_input", /twice/);
  await fails(updateAlt({ id: 199, images: Array.from({ length: 51 }, (_, i) => ({ id: i + 1, alt: "x" })) }, ctx), "invalid_input");
  assert.equal(requests.length, 0);
}

// "" maakt de alt-tekst leeg
{
  const { routes } = photoShop();
  const { ctx } = makeCtx({ routes });
  const r = await updateAlt({ id: 199, images: [{ id: 703, alt: "" }] }, ctx);
  assert.equal(r.images[2].alt, "");
}

// ---- set_product_images ----
const setImages = (await import(tools + "set_product_images.ts")).default;
const { srcProblem } = await import(tools + "set_product_images.ts");

// Een nagebootste winkel zoals set_product_images in de REST-controller van WooCommerce: de lijst vervangt
// alle foto's, de eerste is de hoofdfoto, een src wordt een nieuwe bijlage; weggehaalde bijlagen blijven bestaan.
function imageShop(opts: { refuse?: string } = {}) {
  const library = new Map<number, { id: number; src: string; alt: string }>([
    [701, { id: 701, src: "https://shop.example/a.jpg", alt: "Voorkant" }],
    [702, { id: 702, src: "https://shop.example/b.jpg", alt: "" }],
    [703, { id: 703, src: "https://shop.example/c.jpg", alt: "Zijkant" }],
    [801, { id: 801, src: "https://shop.example/ander.jpg", alt: "" }],
  ]);
  let images = [701, 702, 703];
  let next = 900;
  const routes = {
    "GET /products/199": () => ({ id: 199, images: images.map((i) => ({ ...library.get(i)!, name: "x" })) }),
    "POST /products/199": (req: any) => {
      const list = req.body.images;
      const out: number[] = [];
      for (const img of list) {
        if (img.id) {
          if (!library.has(img.id)) return { __status: 400, body: { code: "woocommerce_product_invalid_image_id", message: `#${img.id} is an invalid image ID.` } };
          out.push(img.id);
        } else {
          if (opts.refuse && img.src.includes(opts.refuse)) return { __status: 400, body: { code: "woocommerce_product_image_upload_error", message: "Error getting remote image." } };
          const id = next++;
          library.set(id, { id, src: `https://shop.example/uploads/${id}.jpg`, alt: img.alt ?? "" });
          out.push(id);
        }
      }
      images = out;
      return { id: 199 };
    },
  };
  return { routes, library, get images() { return images; } };
}

// Volgorde wijzigen, een foto toevoegen en een foto weghalen in één keer; via POST, nooit PUT
{
  const shop = imageShop();
  const { ctx, requests } = makeCtx({ routes: shop.routes });
  const r = await setImages({ id: 199, images: [{ id: 703 }, { src: " https://cdn.example.com/nieuw.jpg ", alt: " Krabpaal van eikenhout " }, { id: 701 }] }, ctx);
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/199", "POST /products/199", "GET /products/199"]);
  assert.deepEqual(requests[1].body, { images: [{ id: 703 }, { src: "https://cdn.example.com/nieuw.jpg", alt: "Krabpaal van eikenhout" }, { id: 701 }] });
  assert.deepEqual(r, {
    id: 199,
    images: [
      { id: 703, src: "https://shop.example/c.jpg", alt: "Zijkant", position: 0 },
      { id: 900, src: "https://shop.example/uploads/900.jpg", alt: "Krabpaal van eikenhout", position: 1 },
      { id: 701, src: "https://shop.example/a.jpg", alt: "Voorkant", position: 2 },
    ],
    added: [900],
    removed: [702],
  });
  // Weggehaald van het product, niet uit de mediabibliotheek
  assert.ok(shop.library.has(702));
}

// Nieuwe foto zonder alt; lege alt gaat niet mee; [] haalt alle foto's weg
{
  const shop = imageShop();
  const { ctx, requests } = makeCtx({ routes: shop.routes });
  await setImages({ id: 199, images: [{ id: 701 }, { src: "https://cdn.example.com/x.webp", alt: "  " }] }, ctx);
  assert.deepEqual(requests[1].body, { images: [{ id: 701 }, { src: "https://cdn.example.com/x.webp" }] });
  const r = await setImages({ id: 199, images: [] }, ctx);
  assert.deepEqual(r.images, []);
  assert.deepEqual(r.removed, [701, 900]);
}

// Een foto van een ander product (ook als hij in de mediabibliotheek staat): fout en niets geschreven
{
  const shop = imageShop();
  const { ctx, requests } = makeCtx({ routes: shop.routes });
  await fails(setImages({ id: 199, images: [{ id: 701 }, { id: 801 }] }, ctx), "invalid_input", /801 does not belong to product 199 \(its images: 701, 702, 703\).*nothing was written/);
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/199"]);
  assert.deepEqual(shop.images, [701, 702, 703]);
}

// De winkel kan een src niet ophalen: invalid_input, foto's ongewijzigd
{
  const shop = imageShop({ refuse: "kapot" });
  const { ctx } = makeCtx({ routes: shop.routes });
  await fails(setImages({ id: 199, images: [{ id: 701 }, { src: "https://cdn.example.com/kapot.jpg" }] }, ctx), "invalid_input", /woocommerce_product_image_upload_error.*Error getting remote image.*not changed/);
  assert.deepEqual(shop.images, [701, 702, 703]);
}

// Onbekend product
{
  const { ctx } = makeCtx({ routes: {} });
  await fails(setImages({ id: 5, images: [{ id: 1 }] }, ctx), "not_found", /No product with id 5/);
}

// De winkel neemt de volgorde niet over: source_error
{
  const shop = imageShop();
  const { ctx } = makeCtx({ routes: { ...shop.routes, "POST /products/199": { id: 199 } } });
  await fails(setImages({ id: 199, images: [{ id: 703 }, { id: 701 }] }, ctx), "source_error", /asked 2, now 3; not in place: 703, 701/);
}

// Ongeldige invoer: niets gevraagd
{
  const { ctx, requests } = makeCtx({ routes: {} });
  const bad = (images: unknown, re: RegExp) => fails(setImages({ id: 199, images }, ctx), "invalid_input", re);
  await fails(setImages({ images: [] }, ctx), "invalid_input", /^id/);
  await fails(setImages({ id: 199 }, ctx), "invalid_input", /full list/);
  await bad("701", /full list/);
  await bad(Array.from({ length: 31 }, (_, i) => ({ id: i + 1 })), /31 items; at most 30/);
  await bad(Array.from({ length: 11 }, (_, i) => ({ src: `https://cdn.example.com/${i}.jpg` })), /11 new images.*at most 10/);
  await bad([701], /images\[0\] must be/);
  await bad([{ id: 701 }, { id: 701 }], /twice/);
  await bad([{ id: 0 }], /images\[0\]\.id/);
  await bad([{ id: 701, alt: "x" }], /not both.*update_product_image_alt/);
  await bad([{ id: 701, src: "https://cdn.example.com/a.jpg" }], /not both/);
  await bad([{ alt: "x" }], /needs id/);
  await bad([{ src: "https://cdn.example.com/a.jpg", position: 0 }], /unknown field "position"/);
  await bad([{ src: "https://cdn.example.com/a.jpg" }, { src: "https://cdn.example.com/a.jpg" }], /src is given twice/);
  await bad([{ src: "https://cdn.example.com/a.jpg", alt: "a\nb" }], /single line/);
  await bad([{ src: "https://cdn.example.com/a.jpg", alt: "x".repeat(301) }], /at most 300/);
  await bad([{ src: "https://cdn.example.com/a.jpg", alt: 5 }], /alt must be text/);
  await bad([{ src: "http://cdn.example.com/a.jpg" }], /https/);
  await bad([{ src: "https://10.0.0.5/a.jpg" }], /private or reserved/);
  assert.equal(requests.length, 0);
}

// Welke src mag
{
  for (const ok of ["https://cdn.example.com/a.jpg", "https://www.krabpalen.nl/wp-content/uploads/x.jpg?v=2", "https://8.8.8.8/a.png", "https://xn--bcher-kva.example/a.jpg", "https://shop.example./a.jpg"]) {
    assert.equal(srcProblem(ok), null, ok);
  }
  const no: [string, RegExp][] = [
    ["http://cdn.example.com/a.jpg", /https/],
    ["ftp://cdn.example.com/a.jpg", /https/],
    ["file:///etc/passwd", /https/],
    ["https://", /no host/],
    ["https:///a.jpg", /no host/],
    ["https://user:pw@cdn.example.com/a.jpg", /user name/],
    ["https://cdn.example.com:8443/a.jpg", /port/],
    ["https://[::1]/a.jpg", /not an IP/],
    ["https://[fd00::1]/a.jpg", /not an IP/],
    ["https://127.0.0.1/a.jpg", /private or reserved/],
    ["https://10.1.2.3/a.jpg", /private or reserved/],
    ["https://172.20.0.1/a.jpg", /private or reserved/],
    ["https://192.168.1.10/a.jpg", /private or reserved/],
    ["https://169.254.169.254/latest/meta-data", /private or reserved/],
    ["https://100.64.0.1/a.jpg", /private or reserved/],
    ["https://0.0.0.0/a.jpg", /private or reserved/],
    ["https://2130706433/a.jpg", /numeric/],
    ["https://0x7f.1/a.jpg", /numeric/],
    ["https://0177.0.0.1/a.jpg", /numeric/],
    ["https://localhost/a.jpg", /public host name/],
    ["https://shop.localhost/a.jpg", /internal/],
    ["https://nas.local/a.jpg", /internal/],
    ["https://metadata.google.internal/a.jpg", /internal/],
    ["https://router.home.arpa/a.jpg", /internal/],
    ["https://bücher.example/a.jpg", /public host name/],
    ["https://cdn.example.com/a b.jpg", /spaces/],
    ["https://-bad.example.com/a.jpg", /invalid host/],
    ["https://cdn.example.com/" + "a".repeat(2000), /longer than 2000/],
  ];
  for (const [src, re] of no) {
    const p = srcProblem(src);
    assert.ok(p && re.test(p), `${src}: ${p}`);
  }
}

// ---- update_product_details ----
const details = (await import(tools + "update_product_details.ts")).default;

// Een nagebootste winkel die het REST-schema van WooCommerce afdwingt zoals de echte: een verkeerde vorm
// geeft 400 rest_invalid_param, niet stilzwijgend een ander resultaat.
function detailShop(init: Record<string, any> = {}, opts: { ignoreMeta?: boolean; ignoreWeight?: boolean; ignoreSku?: boolean; skuOwner?: number } = {}) {
  const state: Record<string, any> = {
    id: 10,
    manage_stock: false,
    stock_status: "instock",
    weight: "20",
    dimensions: { length: "58", width: "68", height: "160" },
    upsell_ids: [203],
    cross_sell_ids: [8223, 8224],
    attributes: [
      { id: 2, name: "Materiaal", slug: "pa_materiaal", position: 0, visible: true, variation: false, options: ["Berkenstammen", "Steigerhout"] },
      { id: 0, name: "Aantal tussenplateaus", slug: "Aantal tussenplateaus", position: 1, visible: true, variation: true, options: ["Twee tussenplateaus"] },
    ],
    meta_data: [
      { id: 1, key: "_kph_specs_order", value: ["attribute_pa_materiaal", "dimensions", "weight"] },
      { id: 2, key: "_kph_specs_dimension_label", value: "Afmetingen krabpaal" },
      { id: 3, key: "_wcvu_extra_product_ids", value: ["8224", "8223"] },
      { id: 4, key: "bol_ean", value: "geheim" },
    ],
    date_modified: "2026-12-15T15:00:00",
    regular_price: "89.95",
    sale_price: "",
    date_on_sale_from: null,
    date_on_sale_to: null,
    status: "publish",
    catalog_visibility: "visible",
    featured: false,
    stock_quantity: null,
    backorders: "no",
    categories: [{ id: 15, name: "Krabpalen", slug: "krabpalen" }],
    tags: [{ id: 31, name: "Eiken", slug: "eiken" }],
    shipping_class: "",
    slug: "krabpaal-eik",
    sku: "KP-1",
    ...init,
  };
  const known = {
    categories: { 15: ["Krabpalen", "krabpalen"], 16: ["Kussens", "kussens"] } as Record<number, string[]>,
    tags: { 31: ["Eiken", "eiken"], 32: ["Berken", "berken"] } as Record<number, string[]>,
  };
  const bad = (msg: string): never => {
    throw Object.assign(new Error(msg), { status: 400, data: { code: "rest_invalid_param", message: msg } });
  };
  const isInt = (v: unknown) => typeof v === "number" && Number.isInteger(v);
  const post = (req: any) => {
    const b = req.body;
    for (const k of Object.keys(b)) {
      if (!["weight", "dimensions", "stock_status", "upsell_ids", "cross_sell_ids", "attributes", "meta_data", "regular_price", "sale_price", "date_on_sale_from", "date_on_sale_to", "status", "catalog_visibility", "featured", "manage_stock", "stock_quantity", "backorders", "categories", "tags", "shipping_class", "slug", "sku"].includes(k)) bad(`unexpected field ${k}`);
    }
    for (const k of ["regular_price", "sale_price", "shipping_class", "slug", "sku"]) if (k in b && typeof b[k] !== "string") bad(`${k} is not of type string.`);
    for (const k of ["date_on_sale_from", "date_on_sale_to"]) if (k in b && b[k] !== null && typeof b[k] !== "string") bad(`${k} is not of type string.`);
    if ("status" in b && !["publish", "draft", "pending", "private"].includes(b.status)) bad("status is not one of publish, draft, pending, private.");
    if ("catalog_visibility" in b && !["visible", "catalog", "search", "hidden"].includes(b.catalog_visibility)) bad("catalog_visibility is not one of visible, catalog, search, hidden.");
    if ("backorders" in b && !["no", "notify", "yes"].includes(b.backorders)) bad("backorders is not one of no, notify, yes.");
    for (const k of ["featured", "manage_stock"]) if (k in b && typeof b[k] !== "boolean") bad(`${k} is not of type boolean.`);
    if ("stock_quantity" in b && !isInt(b.stock_quantity)) bad("stock_quantity is not of type integer.");
    for (const k of ["categories", "tags"]) {
      if (k in b && (!Array.isArray(b[k]) || b[k].some((x: any) => !x || !isInt(x.id)))) bad(`${k}[0][id] is not of type integer.`);
    }
    if ("weight" in b && typeof b.weight !== "string") bad("weight is not of type string.");
    if ("dimensions" in b) {
      if (typeof b.dimensions !== "object" || Array.isArray(b.dimensions)) bad("dimensions is not of type object.");
      for (const [k, v] of Object.entries(b.dimensions)) if (typeof v !== "string") bad(`dimensions[${k}] is not of type string.`);
    }
    if ("stock_status" in b && !["instock", "outofstock", "onbackorder"].includes(b.stock_status)) bad("stock_status is not one of instock, outofstock, onbackorder.");
    for (const k of ["upsell_ids", "cross_sell_ids"]) {
      if (k in b && (!Array.isArray(b[k]) || b[k].some((x: unknown) => !isInt(x)))) bad(`${k}[0] is not of type integer.`);
    }
    if ("attributes" in b) {
      if (!Array.isArray(b.attributes)) bad("attributes is not of type array.");
      b.attributes.forEach((a: any, i: number) => {
        if (typeof a !== "object" || Array.isArray(a)) bad(`attributes[${i}] is not of type object.`);
        if ("id" in a && !isInt(a.id)) bad(`attributes[${i}][id] is not of type integer.`);
        if ("name" in a && typeof a.name !== "string") bad(`attributes[${i}][name] is not of type string.`);
        if ("position" in a && !isInt(a.position)) bad(`attributes[${i}][position] is not of type integer.`);
        for (const f of ["visible", "variation"]) if (f in a && typeof a[f] !== "boolean") bad(`attributes[${i}][${f}] is not of type boolean.`);
        if (!Array.isArray(a.options) || a.options.some((o: unknown) => typeof o !== "string")) bad(`attributes[${i}][options] is not of type array of strings.`);
      });
    }
    if ("meta_data" in b && (!Array.isArray(b.meta_data) || b.meta_data.some((m: any) => typeof m?.key !== "string"))) bad("meta_data[0][key] is required.");

    if ("manage_stock" in b) state.manage_stock = b.manage_stock;
    if ("weight" in b && !opts.ignoreWeight) state.weight = b.weight;
    if ("dimensions" in b) state.dimensions = { ...state.dimensions, ...b.dimensions };
    if ("stock_status" in b && !state.manage_stock) state.stock_status = b.stock_status;
    if ("upsell_ids" in b) state.upsell_ids = b.upsell_ids;
    if ("cross_sell_ids" in b) state.cross_sell_ids = b.cross_sell_ids;
    if ("attributes" in b) {
      // Zoals WooCommerce: een globale eigenschap (id) bewaart de termnamen, een eigen eigenschap de tekst; de lijst vervangt alles.
      state.attributes = b.attributes.map((a: any) => ({ id: a.id ?? 0, name: a.name, slug: a.name, position: a.position, visible: !!a.visible, variation: !!a.variation, options: a.options }));
    }
    if ("meta_data" in b && !opts.ignoreMeta) {
      for (const m of b.meta_data) {
        const hit = state.meta_data.find((x: any) => x.key === m.key);
        if (hit) hit.value = m.value;
        else state.meta_data.push({ id: state.meta_data.length + 1, key: m.key, value: m.value });
      }
    }
    for (const k of ["regular_price", "sale_price", "status", "catalog_visibility", "featured", "backorders", "shipping_class", "slug", "sku"]) {
      if (k in b && !(k === "sku" && opts.ignoreSku)) state[k] = b[k];
    }
    for (const k of ["date_on_sale_from", "date_on_sale_to"]) if (k in b) state[k] = b[k] ? `${b[k].slice(0, 10)}T00:00:00` : null;
    if ("stock_quantity" in b) state.stock_quantity = state.manage_stock ? b.stock_quantity : null;
    if (state.manage_stock && state.stock_quantity !== null) state.stock_status = state.stock_quantity > 0 ? "instock" : "outofstock";
    // Zoals WooCommerce: onbekende term-ids worden genegeerd
    for (const k of ["categories", "tags"] as const) {
      if (k in b) state[k] = b[k].filter((x: any) => known[k][x.id]).map((x: any) => ({ id: x.id, name: known[k][x.id][0], slug: known[k][x.id][1] }));
    }
    state.date_modified = "2026-12-15T16:00:00";
    return state;
  };
  const others = opts.skuOwner ? [{ id: opts.skuOwner, name: "Andere &amp; paal", sku: "KP-2" }] : [];
  return {
    state,
    routes: {
      "GET /products/10": () => state,
      "POST /products/10": post,
      "GET /products": (req: any) => (req.query?.sku === "KP-2" ? others : []),
      "GET /products/shipping_classes": () => [{ id: 4, name: "Pakket groot", slug: "pakket-groot" }, { id: 5, name: "Pallet", slug: "pallet" }],
    },
  };
}

// Alles in één keer: één GET, één POST in de vorm van het REST-schema, één GET om terug te lezen
{
  const { routes, state } = detailShop();
  const { ctx, requests } = makeCtx({ routes });
  const r = await details(
    {
      id: 10,
      weight: 22.5,
      dimensions: { height: "170", width: 70 },
      stock_status: "onbackorder",
      attributes: [
        { name: "materiaal", options: ["Steigerhout", "Berkenstammen"] },
        { name: "Aantal tussenplateaus", options: ["Drie tussenplateaus"], visible: false },
        { name: "Plaatsing", options: ["Vrijstaand"] },
      ],
      specs: { order: ["weight", "dimensions"], dimension_label: "Maten", note: "Indicatie." },
      upsell_ids: [203, "11"],
      cross_sell_ids: [],
      visual_upsells: { extras: [8223], alternatives: [41, 42] },
    },
    ctx,
  );
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/10", "POST /products/10", "GET /products/10"]);
  const b = requests[1].body;
  assert.equal(b.weight, "22.5");
  assert.deepEqual(b.dimensions, { height: "170", width: "70" });
  assert.equal(b.stock_status, "onbackorder");
  assert.deepEqual(b.upsell_ids, [203, 11]);
  assert.deepEqual(b.cross_sell_ids, []);
  // Bestaande eigenschappen houden hun id en variation; positie volgt de lijst; nieuwe is een eigen eigenschap
  assert.deepEqual(b.attributes, [
    { id: 2, name: "Materiaal", position: 0, visible: true, variation: false, options: ["Steigerhout", "Berkenstammen"] },
    { name: "Aantal tussenplateaus", position: 1, visible: false, variation: true, options: ["Drie tussenplateaus"] },
    { name: "Plaatsing", position: 2, visible: true, variation: false, options: ["Vrijstaand"] },
  ]);
  // Opslagvorm van de bestaande meta nagebootst: ids als tekst in een lijst
  assert.deepEqual(b.meta_data, [
    { key: "_kph_specs_order", value: ["weight", "dimensions"] },
    { key: "_kph_specs_dimension_label", value: "Maten" },
    { key: "_kph_specs_note", value: "Indicatie." },
    { key: "_wcvu_extra_product_ids", value: ["8223"] },
    { key: "_wcvu_similar_product_ids", value: ["41", "42"] },
  ]);
  assert.equal(state.meta_data.find((m: any) => m.key === "bol_ean").value, "geheim"); // andere meta onaangeroerd
  assert.equal(r.weight, "22.5");
  assert.deepEqual(r.dimensions, { length: "58", width: "70", height: "170" });
  assert.equal(r.stock_status, "onbackorder");
  assert.deepEqual(r.upsell_ids, [203, 11]);
  assert.deepEqual(r.cross_sell_ids, []);
  assert.deepEqual(r.specs, { order: ["weight", "dimensions"], dimension_label: "Maten", note: "Indicatie." });
  assert.deepEqual(r.visual_upsells, { extras: [8223], alternatives: [41, 42] });
  assert.deepEqual(r.attributes.map((a: any) => a.name), ["Materiaal", "Aantal tussenplateaus", "Plaatsing"]);
  assert.equal(r.attributes[1].visible, false);
  assert.equal("meta_data" in r, false);
}

// Alleen wat is meegegeven gaat naar de winkel; een lege lijst en "" maken leeg
{
  const { routes, state } = detailShop();
  const { ctx, requests } = makeCtx({ routes });
  const r = await details({ id: 10, weight: "", visual_upsells: { extras: [] }, specs: { note: "" } }, ctx);
  assert.deepEqual(requests[1].body, {
    weight: "",
    meta_data: [
      { key: "_kph_specs_note", value: "" },
      { key: "_wcvu_extra_product_ids", value: [] },
    ],
  });
  assert.equal(r.weight, null);
  assert.deepEqual(r.visual_upsells.extras, []);
  assert.equal(state.upsell_ids[0], 203);
}

// Meta in tekstvorm ("1,2,3") blijft tekstvorm; ids als getal blijven getal
{
  const { routes } = detailShop({
    meta_data: [
      { id: 1, key: "_kph_specs_order", value: "weight,dimensions" },
      { id: 2, key: "_wcvu_extra_product_ids", value: "8224,8223" },
      { id: 3, key: "_wcvu_similar_product_ids", value: [41] },
    ],
  });
  const { ctx, requests } = makeCtx({ routes });
  const r = await details({ id: 10, specs: { order: ["dimensions", "weight"] }, visual_upsells: { extras: [5, 6], alternatives: [7] } }, ctx);
  assert.deepEqual(requests[1].body.meta_data, [
    { key: "_kph_specs_order", value: "dimensions,weight" },
    { key: "_wcvu_extra_product_ids", value: "5,6" },
    { key: "_wcvu_similar_product_ids", value: [7] },
  ]);
  assert.deepEqual(r.specs.order, ["dimensions", "weight"]);
}

// Een globale eigenschap op id en zijn termnamen
{
  const { routes } = detailShop();
  const { ctx, requests } = makeCtx({ routes });
  await details({ id: 10, attributes: [{ id: 2, name: "x", options: ["Eik"], variation: true }] }, ctx);
  assert.deepEqual(requests[1].body.attributes, [{ id: 2, name: "Materiaal", position: 0, visible: true, variation: true, options: ["Eik"] }]);
}

// Foute vormen naar de winkel worden daar met 400 geweigerd: de nagebootste winkel doet dat net als WooCommerce
{
  const { routes } = detailShop();
  const { ctx } = makeCtx({ routes });
  for (const body of [
    { weight: 20 },
    { dimensions: { height: 170 } },
    { upsell_ids: ["11"] },
    { upsell_ids: [{ id: 11 }] },
    { attributes: [{ name: "X", options: "a" }] },
    { attributes: [{ name: "X", options: ["a"], visible: "yes" }] },
    { stock_status: "in_stock" },
  ]) {
    await assert.rejects(ctx.request({ method: "POST", path: "/products/10", body }), (e: any) => e.status === 400 && e.data.code === "rest_invalid_param");
  }
}

// Wat de winkel niet overneemt: source_error met de velden
{
  const { routes } = detailShop({}, { ignoreMeta: true });
  const { ctx } = makeCtx({ routes });
  await fails(details({ id: 10, specs: { note: "X" }, visual_upsells: { extras: [1] } }, ctx), "source_error", /specs\.note, visual_upsells\.extras/);
  const { routes: r2 } = detailShop({}, { ignoreWeight: true });
  const { ctx: c2 } = makeCtx({ routes: r2 });
  await fails(details({ id: 10, weight: "30" }, c2), "source_error", /weight \(now "20"\)/);
}

// Voorraad bijhouden: stock_status volgt de aantallen, dus geen stille mislukking
{
  const { routes } = detailShop({ manage_stock: true });
  const { ctx, requests } = makeCtx({ routes });
  await fails(details({ id: 10, stock_status: "outofstock" }, ctx), "invalid_input", /manages its stock/);
  assert.equal(requests.length, 1);
  const r = await details({ id: 10, stock_status: "instock", weight: "21" }, ctx); // gelijk aan nu: geen bezwaar
  assert.equal(r.weight, "21");
}

// Prijs, actie, status, voorraad, indeling, verzendklasse, slug en sku: één POST in REST-vorm, daarna teruggelezen
{
  const { routes, state } = detailShop();
  const { ctx, requests } = makeCtx({ routes });
  const r = await details(
    {
      id: 10,
      regular_price: 79.95,
      sale_price: "69.5",
      date_on_sale_from: "2026-12-20",
      date_on_sale_to: "2027-01-05",
      status: "draft",
      catalog_visibility: "search",
      featured: true,
      manage_stock: true,
      stock_quantity: 7,
      backorders: "notify",
      categories: [15, 16],
      tags: [],
      shipping_class: "pakket-groot",
      slug: "krabpaal-eik-groot",
      sku: "KP-9",
    },
    ctx,
  );
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/10", "GET /products", "GET /products/shipping_classes", "POST /products/10", "GET /products/10"]);
  assert.deepEqual(requests[3].body, {
    regular_price: "79.95",
    sale_price: "69.5",
    date_on_sale_from: "2026-12-20",
    date_on_sale_to: "2027-01-05",
    status: "draft",
    catalog_visibility: "search",
    featured: true,
    manage_stock: true,
    stock_quantity: 7,
    backorders: "notify",
    categories: [{ id: 15 }, { id: 16 }],
    tags: [],
    shipping_class: "pakket-groot",
    slug: "krabpaal-eik-groot",
    sku: "KP-9",
  });
  assert.equal(r.regular_price, "79.95");
  assert.equal(r.sale_price, "69.5");
  assert.equal(r.date_on_sale_from, "2026-12-20T00:00:00");
  assert.equal(r.status, "draft");
  assert.equal(r.catalog_visibility, "search");
  assert.equal(r.featured, true);
  assert.equal(r.manage_stock, true);
  assert.equal(r.stock_quantity, 7);
  assert.equal(r.stock_status, "instock");
  assert.equal(r.backorders, "notify");
  assert.deepEqual(r.categories.map((c: any) => c.id), [15, 16]);
  assert.deepEqual(r.tags, []);
  assert.equal(r.shipping_class, "pakket-groot");
  assert.equal(r.slug, "krabpaal-eik-groot");
  assert.equal(r.sku, "KP-9");
  assert.equal(state.sku, "KP-9");
}

// Actie weghalen: sale_price "" en null-datums; leeg verzendklasse zonder opzoeken
{
  const { routes } = detailShop({ sale_price: "50", date_on_sale_from: "2026-12-01T00:00:00" });
  const { ctx, requests } = makeCtx({ routes });
  const r = await details({ id: 10, sale_price: "", date_on_sale_from: null, shipping_class: "", sku: "" }, ctx);
  assert.deepEqual(requests[1].body, { sale_price: "", date_on_sale_from: null, shipping_class: "", sku: "" });
  assert.deepEqual(requests.map((q) => `${q.method} ${q.path}`), ["GET /products/10", "POST /products/10", "GET /products/10"]);
  assert.equal(r.sale_price, null);
  assert.equal(r.date_on_sale_from, null);
  assert.equal(r.sku, null);
}

// Een sku van een ander product, een onbekende verzendklasse en stock_status bij manage_stock: fout zonder te schrijven
{
  const { routes } = detailShop({}, { skuOwner: 77 });
  const { ctx, requests } = makeCtx({ routes });
  await fails(details({ id: 10, sku: "KP-2", regular_price: "1" }, ctx), "invalid_input", /sku "KP-2" already belongs to product 77 \(Andere & paal\).*nothing was written/);
  await fails(details({ id: 10, shipping_class: "pallet-xl" }, ctx), "invalid_input", /No shipping class.*pallet-xl/);
  await fails(details({ id: 10, stock_status: "outofstock", manage_stock: true }, ctx), "invalid_input", /manages its stock/);
  await fails(details({ id: 10, stock_quantity: 3 }, ctx), "invalid_input", /manage_stock to true/);
  assert.ok(!requests.some((q) => q.method === "POST"));
  // De eigen sku van het product is geen dubbele
  const { routes: r2 } = detailShop({ sku: "KP-2" }, { skuOwner: 10 });
  const { ctx: c2 } = makeCtx({ routes: r2 });
  assert.equal((await details({ id: 10, sku: "KP-2" }, c2)).sku, "KP-2");
  // manage_stock uitzetten in dezelfde aanroep maakt stock_status weer vrij
  const { routes: r3 } = detailShop({ manage_stock: true });
  const { ctx: c3 } = makeCtx({ routes: r3 });
  const r = await details({ id: 10, manage_stock: false, stock_status: "outofstock" }, c3);
  assert.equal(r.manage_stock, false);
}

// Wat de winkel niet overneemt wordt per veld gemeld, ook onbekende term-ids
{
  const { routes } = detailShop({}, { ignoreSku: true });
  const { ctx } = makeCtx({ routes });
  await fails(details({ id: 10, sku: "KP-9", categories: [15, 999], tags: [32, 998] }, ctx), "source_error", /categories \(now \[15\]\), tags \(now \[32\]\), sku \(now "KP-1"\)/);
}

// Een duplicaat dat de winkel zelf weigert (race): invalid_input
{
  const { routes } = detailShop();
  routes["POST /products/10"] = () => ({ __status: 400, message: "dup", body: { code: "product_invalid_sku" } });
  const { ctx } = makeCtx({ routes });
  await fails(details({ id: 10, sku: "KP-8" }, ctx), "invalid_input", /already in use/);
}

// Onbekend product
{
  const { ctx } = makeCtx({ routes: {} });
  await fails(details({ id: 404, weight: "1" }, ctx), "not_found");
}

// Foute invoer: niets naar de winkel
{
  const { ctx, requests } = makeCtx({ routes: {} });
  const bad = (args: any, re?: RegExp) => fails(details({ id: 10, ...args }, ctx), "invalid_input", re);
  await fails(details({ id: "10", weight: "1" }, ctx), "invalid_input");
  await bad({}, /Nothing to change/);
  await bad({ weight: "twintig" }, /plain number/);
  await bad({ weight: "1,5" }, /dot/);
  await bad({ dimensions: "58x68" }, /object/);
  await bad({ dimensions: { depth: "5" } }, /no field "depth"/);
  await bad({ stock_status: "in_stock" }, /instock/);
  await bad({ upsell_ids: 11 }, /list of product ids/);
  await bad({ upsell_ids: [10] }, /itself/);
  await bad({ cross_sell_ids: [1, 1] }, /twice/);
  await bad({ cross_sell_ids: [0] }, /product id/);
  await bad({ visual_upsells: { extras: [5], alternatives: [5] } }, /both an extra and an alternative/);
  await bad({ visual_upsells: { more: [] } }, /no field "more"/);
  await bad({ specs: { order: "weight" } }, /list of row keys/);
  await bad({ specs: { order: ["a", "a"] } }, /twice/);
  await bad({ specs: { note: 5 } }, /specs\.note/);
  await bad({ attributes: "x" }, /list/);
  await bad({ attributes: [{ name: "X" }] }, /options/);
  await bad({ attributes: [{ name: "X", options: [] }] }, /options/);
  await bad({ attributes: [{ name: "X", options: ["a"], visible: "ja" }] }, /visible/);
  await bad({ attributes: [{ name: "X", options: ["a"] }, { name: " x ", options: ["b"] }] }, /twice/);
  await bad({ regular_price: "" }, /cannot be empty/);
  await bad({ regular_price: "59,95" }, /dot/);
  await bad({ sale_price: "x" }, /plain number/);
  await bad({ date_on_sale_from: "20-12-2026" }, /ISO date/);
  await bad({ date_on_sale_from: "2026-12-20", date_on_sale_to: "2026-12-01" }, /after/);
  await bad({ status: "trash" }, /publish, draft/);
  await bad({ catalog_visibility: "none" }, /visible, catalog/);
  await bad({ backorders: "maybe" }, /no, notify, yes/);
  await bad({ featured: "ja" }, /true or false/);
  await bad({ manage_stock: 1 }, /true or false/);
  await bad({ stock_quantity: -1 }, /whole number/);
  await bad({ stock_quantity: 1.5 }, /whole number/);
  await bad({ categories: [] }, /at least 1/);
  await bad({ categories: [1, 1] }, /twice/);
  await bad({ tags: ["x"] }, /tags\[0\]/);
  await bad({ tags: "5" }, /list of ids/);
  await bad({ shipping_class: "Pakket Groot" }, /slug/);
  await bad({ slug: "Krabpaal Eik" }, /slug/);
  await bad({ sku: 5 }, /sku must be text/);
  assert.equal(requests.length, 0);
}
