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
