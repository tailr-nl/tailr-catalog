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
    brands: ("brands" in req.body ? req.body.brands : [5]).map((id: number) => {
      const b = all.find((x) => x.id === id)!;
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
  assert.deepEqual(requests[1].body, { global_unique_id: "4006381333931", brands: [5] });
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
  assert.deepEqual(requests[1].body, { brands: [6] });
  assert.deepEqual(r.brands, [{ id: 6, name: "Kat & Co", slug: "kat-co" }]);
  await setIds({ id: 10, brand: " 6 " }, ctx);
  assert.deepEqual(requests[3].body, { brands: [6] });
  await fails(setIds({ id: 10, brand: 8 }, ctx), "not_found", /No brand with id 8/);
}

// Merknaam met & en op slug
{
  const { ctx, requests } = makeCtx({
    routes: { "GET /products/brands": brandSearch, "POST /products/10": (req: any) => savedIds(req) },
  });
  await setIds({ id: 10, brand: "Kat & Co" }, ctx);
  assert.deepEqual(requests.at(-1)!.body, { brands: [6] });
  await setIds({ id: 10, brand: "eikenhof" }, ctx);
  assert.deepEqual(requests.at(-1)!.body, { brands: [7] });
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
  assert.deepEqual(requests[5].body, { brands: [9] });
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
