import { brandOf, fetchBrands, noBrands } from "./lib/brands";

type Row = Record<string, any>;
type Brand = { id: number; name: string; slug: string };

/**
 * De GTIN (`global_unique_id`, WooCommerce 9.2+) en/of het merk (productmerken, WooCommerce 9.6+) van
 * één product zetten. Alleen meegegeven velden gaan naar de shop; weglaten laat ze staan.
 *
 * - `gtin`: 8, 12, 13 of 14 cijfers met een geldig GS1-controlecijfer; "" maakt hem leeg.
 * - `brand`: naam of slug van een bestaand merk, of zijn id (getal of alleen cijfers); het product krijgt dan precies dat
 *   ene merk. "" haalt alle merken weg. Een onbekende naam wordt alleen aangemaakt met `create_brand: true`.
 *
 * Het product zelf gaat in één verzoek: POST /products/<id>, net als update_product_content.
 * WooCommerce werkt een product met POST net zo bij als met PUT; PUT /products/{id} is het verzoek van
 * update_product, en een verzoek volgt het recht van de functie die het declareert. Daarvoor hooguit
 * het merk opzoeken (GET /products/brands of /products/brands/<id>) en, alleen met create_brand,
 * het merk aanmaken (POST /products/brands). Andere velden en meta schrijft de functie niet.
 *
 * Antwoord: { id, gtin, brands: [{ id, name, slug }], date_modified } zoals het product daarna in de
 * winkel staat; gtin null = geen GTIN.
 */

const LENGTHS = new Set([8, 12, 13, 14]);

export function validGtin(code: string): boolean {
  if (!/^\d+$/.test(code) || !LENGTHS.has(code.length)) return false;
  // GS1: van rechts (zonder controlecijfer) afwisselend gewicht 3 en 1.
  let sum = 0;
  for (let i = code.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(code[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

const decode = (s: string) =>
  s
    .replace(/&#0*39;|&#x0*27;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const norm = (s: string) => decode(s).trim().replace(/\s+/g, " ").toLocaleLowerCase("nl");

export default async function setProductIdentifiers(args: Row, ctx: any) {
  const id = args.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 2_000_000_000) ctx.fail("invalid_input", "id must be a whole number from 1 to 2000000000");

  // ---- GTIN ----
  let gtin: string | undefined;
  if (args.gtin !== undefined && args.gtin !== null) {
    if (typeof args.gtin !== "string") ctx.fail("invalid_input", 'gtin must be text of digits, e.g. "8712345678906" ("" clears it; leave it out to keep it)');
    const g = args.gtin.trim();
    if (g !== "" && !validGtin(g)) {
      if (!/^\d+$/.test(g)) ctx.fail("invalid_input", "gtin may only contain digits");
      if (!LENGTHS.has(g.length)) ctx.fail("invalid_input", `gtin must have 8, 12, 13 or 14 digits, not ${g.length}`);
      ctx.fail("invalid_input", "gtin has a wrong check digit (last digit); check the number");
    }
    gtin = g;
  }

  // ---- Merk ----
  let brandArg: number | string | undefined;
  if (args.brand !== undefined && args.brand !== null) {
    // Alleen cijfers = een merk-id (zoals list_brands het geeft).
    const b = typeof args.brand === "string" && /^\s*\d{1,10}\s*$/.test(args.brand) ? Number(args.brand) : args.brand;
    if (typeof b === "number") {
      if (!Number.isInteger(b) || b < 1 || b > 2_000_000_000) ctx.fail("invalid_input", "brand as a number must be a brand id (whole number from 1)");
      brandArg = b;
    } else if (typeof b === "string") {
      if (b.trim().length > 200) ctx.fail("invalid_input", "brand is too long: at most 200 characters");
      brandArg = b.trim();
    } else {
      ctx.fail("invalid_input", 'brand must be a brand name or a brand id; "" removes the brand');
    }
  }
  const createBrand = args.create_brand === true;
  if (args.create_brand !== undefined && args.create_brand !== null && typeof args.create_brand !== "boolean") ctx.fail("invalid_input", "create_brand must be true or false");
  if (createBrand && typeof brandArg !== "string") ctx.fail("invalid_input", "create_brand only works with a brand name");

  if (gtin === undefined && brandArg === undefined) ctx.fail("invalid_input", "Nothing to change: give gtin and/or brand");

  // Het merk vinden (of, met create_brand, aanmaken) voordat het product verandert.
  let brand: Brand | null | undefined;
  if (typeof brandArg === "number") {
    try {
      const r = await ctx.request({ method: "GET", path: `/products/brands/${brandArg}` });
      brand = brandOf(r.data ?? {});
    } catch (e: any) {
      if (e?.data?.code === "rest_no_route") ctx.fail("not_found", "This shop has no product brands (WooCommerce 9.6 or later, Products > Brands)");
      if (e?.status === 404 || e?.status === 400) ctx.fail("not_found", `No brand with id ${brandArg}; list_brands shows the brands`);
      throw e;
    }
  } else if (brandArg === "") {
    brand = null;
  } else if (typeof brandArg === "string") {
    const want = norm(brandArg);
    const match = (rows: Row[]) => {
      const byName = rows.filter((r) => typeof r?.name === "string" && norm(r.name) === want);
      return byName.length ? byName : rows.filter((r) => typeof r?.slug === "string" && r.slug.toLowerCase() === brandArg.toLowerCase());
    };
    let hits = match((await fetchBrands(ctx, brandArg, 2)).rows);
    // WordPress bewaart & als &amp; in de naam, dus zoeken op "A & B" vindt niets: dan de hele lijst.
    if (!hits.length) hits = match((await fetchBrands(ctx, undefined, 2)).rows);
    if (hits.length > 1) {
      ctx.fail("invalid_input", `More than one brand is called "${brandArg}": ${hits.map((h) => `${decode(String(h.name))} (id ${h.id})`).join(", ")}. Give the id as brand`);
    }
    if (hits.length === 1) {
      brand = brandOf(hits[0]);
    } else if (!createBrand) {
      ctx.fail("not_found", `No brand "${brandArg}" in the shop. list_brands shows the brands; to create it, call again with create_brand: true`);
    } else {
      try {
        const r = await ctx.request({ method: "POST", path: "/products/brands", body: { name: brandArg } });
        brand = brandOf(r.data ?? {});
      } catch (e: any) {
        if (noBrands(e)) ctx.fail("not_found", "This shop has no product brands (WooCommerce 9.6 or later, Products > Brands)");
        throw e;
      }
      if (!Number.isInteger(brand!.id) || brand!.id < 1) ctx.fail("source_error", "The shop did not return the new brand");
    }
  }

  // ---- Het product ----
  const body: Row = {};
  if (gtin !== undefined) body.global_unique_id = gtin;
  if (brand !== undefined) body.brands = brand ? [{ id: brand.id }] : []; // het REST-schema van WooCommerce wil objecten, geen losse ids

  let product: Row;
  try {
    product = (await ctx.request({ method: "POST", path: `/products/${id}`, body })).data ?? {};
  } catch (e: any) {
    const code = e?.data?.code;
    if (e?.status === 404 || code === "woocommerce_rest_product_invalid_id") ctx.fail("not_found", `No product with id ${id}`);
    if (code === "product_invalid_global_unique_id") {
      ctx.fail("conflict", `The shop refused GTIN ${gtin}: another product (or variation) already has it, or it is not valid. Nothing was changed`);
    }
    throw e;
  }

  const brands: Brand[] = (Array.isArray(product.brands) ? product.brands : []).map(brandOf).map((b: Brand) => ({ ...b, name: decode(b.name) }));
  const nowGtin = typeof product.global_unique_id === "string" && product.global_unique_id !== "" ? product.global_unique_id : null;

  if (gtin !== undefined && !("global_unique_id" in product)) {
    ctx.fail("source_error", "This shop does not support global_unique_id (WooCommerce 9.2 or later needed); check the product with get_product");
  }
  if (brand !== undefined) {
    const got = brands.map((b) => b.id).sort().join(",");
    const want = brand ? String(brand.id) : "";
    if (!("brands" in product) || got !== want) {
      ctx.fail(
        "source_error",
        `The shop did not apply the brand (product now has: ${brands.map((b) => b.name).join(", ") || "no brand"}; GTIN now: ${nowGtin ?? "none"}). Check the product with get_product`,
      );
    }
  }

  return {
    id: Number.isInteger(product.id) ? product.id : id,
    gtin: nowGtin,
    brands,
    date_modified: typeof product.date_modified === "string" ? product.date_modified : null,
  };
}
