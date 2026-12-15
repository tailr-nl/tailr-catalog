import { V10, eanOf, rethrow, type Row } from "./lib/bol";
import { NEW_PRODUCT, languageOf } from "./lib/content";

/**
 * Wat bol nu over een product (EAN) in de catalogus heeft (GET /retailer/content/catalog-products/{ean}):
 * of het gepubliceerd is, de productgroep (chunk), het verrijkingsniveau, de attributen en de
 * partijen (zoals het merk). Die content kan van meerdere verkopers komen, niet alleen van deze
 * winkel. Een EAN die bol niet kent geeft not_found: dan is het een nieuw product, waarvoor
 * submit_product_content ook Name, Product Classification en de fabrikant nodig heeft.
 */
export default async function getCatalogProduct(args: Row, ctx: any) {
  const ean = eanOf(ctx, args.ean);
  const language = languageOf(ctx, args.language);
  let d: Row;
  try {
    const res = await ctx.request({ method: "GET", path: `/retailer/content/catalog-products/${ean}`, headers: { accept: V10, "accept-language": language } });
    d = (res?.data ?? {}) as Row;
  } catch (e: any) {
    if (Number(e?.status) === 404) {
      ctx.fail("not_found", `bol has no catalog product with EAN ${ean}. For a new product, submit_product_content also needs ${NEW_PRODUCT.join(", ")}`);
    }
    rethrow(ctx, e);
  }
  // De specificatie geeft één product; de functionele documentatie toont { products: [ … ] }.
  const p: Row = Array.isArray(d.products) ? (d.products[0] ?? {}) : d;

  const attributes = (Array.isArray(p.attributes) ? p.attributes : []).map((a: Row) => {
    const values = (Array.isArray(a.values) ? a.values : []).map((v: Row) => {
      const out: Row = { value: v?.value ?? null };
      if (v?.unitId) out.unit_id = v.unitId;
      if (v?.valueId) out.value_id = v.valueId;
      return out;
    });
    return { id: a.id ?? null, values };
  });
  const parties = (Array.isArray(p.parties) ? p.parties : []).map((x: Row) => ({ name: x.name ?? null, role: x.role ?? null, type: x.type ?? null }));
  return {
    ean,
    language,
    published: typeof p.published === "boolean" ? p.published : null,
    chunk_id: p.gpc?.chunkId ?? null,
    enrichment_level: typeof p.enrichment?.status === "number" ? p.enrichment.status : null,
    brand: parties.find((x: Row) => x.role === "BRAND")?.name ?? attributes.find((a: Row) => a.id === "Brand")?.values[0]?.value ?? null,
    parties,
    series: (Array.isArray(p.series) ? p.series : []).map((s: Row) => s?.name).filter(Boolean),
    attributes,
  };
}
