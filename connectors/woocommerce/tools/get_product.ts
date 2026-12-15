import { PHOTOS_PATH, photoInfo, photosById } from "./lib/photos";

type Row = Record<string, any>;

/**
 * Eén product met alle gewone velden van WooCommerce, plus de koppelingen en marketinggegevens als
 * nette, benoemde velden: upsells en cross-sells met naam, GTIN en merken, en een vaste lijst
 * meta-sleutels van bekende plug-ins (ondertitel, eigenschappentabel, Visual Upsells, maker en
 * vergoeding, bol-plaatsvervanger, Google for WooCommerce).
 *
 * Per foto in images ook width, height, mime_type en filesize van het origineel, als de shop de plug-in
 * met de route wc/v3/kph/productfotos heeft; anders zijn ze null.
 *
 * Nooit de ruwe meta_data: andere plug-ins kunnen er geheimen of interne gegevens in zetten. Een veld
 * van een plug-in die de shop niet heeft, ontbreekt gewoon (of is null bij Google).
 */

const MAX_LINKED = 100;
const MAX_TEXT = 2000;

/** Google for WooCommerce: kenmerken in meta `_wc_gla_<id>` (AttributeManager van de plug-in). */
const GLA_ATTRIBUTES: Record<string, string> = {
  gtin: "gtin",
  mpn: "mpn",
  brand: "brand",
  condition: "condition",
  gender: "gender",
  size: "size",
  sizeSystem: "size_system",
  sizeType: "size_type",
  color: "color",
  material: "material",
  pattern: "pattern",
  ageGroup: "age_group",
  multipack: "multipack",
  isBundle: "is_bundle",
  availabilityDate: "availability_date",
  adult: "adult",
};
const GLA = "_wc_gla_";

const OMIT = new Set(["_links", "meta_data", "related_ids", "upsell_ids", "cross_sell_ids"]);

/** Een meta-waarde als eenvoudige waarde: tekst (ingekort), getal, ja/nee, of een korte lijst daarvan. */
function plain(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.slice(0, MAX_TEXT);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return value;
  if (depth >= 2) return null;
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => plain(v, depth + 1));
  if (typeof value === "object") {
    const out: Row = {};
    for (const [k, v] of Object.entries(value as Row).slice(0, 100)) out[k.slice(0, 100)] = plain(v, depth + 1);
    return out;
  }
  return null;
}

/** Product-ids uit een meta-waarde: een lijst, "1,2,3", een JSON-lijst als tekst, of één id. */
function ids(value: unknown): number[] {
  let list: unknown[] = [];
  if (Array.isArray(value)) list = value;
  else if (typeof value === "number") list = [value];
  else if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("[")) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        /* geen JSON */
      }
    } else list = text.split(/[\s,;]+/);
  } else if (value && typeof value === "object") list = Object.values(value as Row);
  const out: number[] = [];
  for (const v of list) {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out.slice(0, MAX_LINKED);
}

export default async function getProduct(args: Row, ctx: any) {
  const id = args.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 2_000_000_000) ctx.fail("invalid_input", "id must be a whole number from 1 to 2000000000");
  let product: Row;
  try {
    product = (await ctx.request({ method: "GET", path: `/products/${id}` })).data ?? {};
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", `No product with id ${id}`);
    throw e;
  }

  // Alleen de sleutels uit de vaste lijst; de laatste waarde wint, zoals get_meta in WooCommerce.
  const meta = new Map<string, unknown>();
  for (const m of Array.isArray(product.meta_data) ? product.meta_data : []) {
    if (m && typeof m.key === "string") meta.set(m.key, m.value);
  }
  const has = (key: string) => meta.has(key);
  const get = (key: string) => meta.get(key);
  const empty = (v: unknown) => v === undefined || v === null || v === "";

  const upsells = ids(product.upsell_ids);
  const crossSells = ids(product.cross_sell_ids);
  const extras = ids(get("_wcvu_extra_product_ids"));
  const similar = ids(get("_wcvu_similar_product_ids"));
  const mapped = ids(get("_kph_mapped_to_product"));

  // Namen van gekoppelde producten in één verzoek. Lukt dat niet, dan alleen de ids (naam null).
  const names = new Map<number, Row>();
  const all = [...new Set([...upsells, ...crossSells, ...extras, ...similar, ...mapped])].slice(0, MAX_LINKED);
  let namesMissing = false;
  if (all.length) {
    try {
      const res = await ctx.request({
        method: "GET",
        path: "/products",
        query: { include: all.join(","), per_page: all.length, _fields: "id,name,status" },
      });
      for (const p of Array.isArray(res.data) ? res.data : []) {
        if (p && Number.isInteger(p.id)) names.set(p.id, p);
      }
    } catch {
      namesMissing = true;
    }
  }
  const linked = (list: number[]) =>
    list.map((pid) => {
      const p = names.get(pid);
      return { id: pid, name: typeof p?.name === "string" ? p.name.slice(0, 200) : null, status: typeof p?.status === "string" ? p.status : null };
    });

  const out: Row = {};
  for (const [k, v] of Object.entries(product)) if (!OMIT.has(k)) out[k] = v;

  out.upsell_ids = linked(upsells);
  out.cross_sell_ids = linked(crossSells);
  out.global_unique_id = typeof product.global_unique_id === "string" ? product.global_unique_id : null;
  out.brands = Array.isArray(product.brands)
    ? product.brands.map((b: Row) => ({ id: b?.id ?? null, name: typeof b?.name === "string" ? b.name : null, slug: typeof b?.slug === "string" ? b.slug : null }))
    : [];

  if (has("_product_subtitle")) out.subtitle = plain(get("_product_subtitle"));

  if (has("_kph_specs_order") || has("_kph_specs_dimension_label") || has("_kph_specs_note")) {
    out.specs = {
      order: plain(get("_kph_specs_order")),
      dimension_label: plain(get("_kph_specs_dimension_label")),
      note: plain(get("_kph_specs_note")),
    };
  }

  if (has("_wcvu_extra_product_ids") || has("_wcvu_similar_product_ids")) {
    out.visual_upsells = { extras: linked(extras), alternatives: linked(similar) };
  }

  if (has("_kph_default_maker") || has("_kph_maker_fee_type") || has("_kph_maker_fee_value")) {
    out.maker = {
      default_maker: plain(get("_kph_default_maker")),
      fee_type: plain(get("_kph_maker_fee_type")),
      fee_value: plain(get("_kph_maker_fee_value")),
    };
  }

  if (has("_kph_mapped_to_product")) out.mapped_to_product = mapped.length ? linked(mapped)[0] : null;

  if ([...meta.keys()].some((k) => k.startsWith(GLA))) {
    const attributes: Row = {};
    for (const [key, name] of Object.entries(GLA_ATTRIBUTES)) {
      const v = get(GLA + key);
      if (!empty(v)) attributes[name] = plain(v);
    }
    out.google = {
      attributes,
      visibility: empty(get(GLA + "visibility")) ? null : plain(get(GLA + "visibility")),
      sync_status: empty(get(GLA + "sync_status")) ? null : plain(get(GLA + "sync_status")),
      mc_status: empty(get(GLA + "mc_status")) ? null : plain(get(GLA + "mc_status")),
    };
  }

  // Afmetingen, type en grootte per foto, uit de plug-in van de shop. Lukt dat niet, dan null.
  let photosMissing = false;
  if (Array.isArray(product.images) && product.images.length) {
    let info = new Map<number, Row>();
    try {
      info = photosById((await ctx.request({ method: "GET", path: PHOTOS_PATH, query: { product_id: id } })).data ?? {});
    } catch {
      photosMissing = true;
    }
    out.images = product.images.map((img: Row) => {
      const f = img && Number.isInteger(img.id) ? info.get(img.id) : undefined;
      if (img && Number.isInteger(img.id) && !f && !photosMissing) photosMissing = true;
      return { ...img, ...photoInfo(f ?? {}) };
    });
  }

  const notes: string[] = [];
  if (namesMissing) notes.push("The names of linked products could not be fetched; only their ids are given.");
  if (photosMissing) notes.push("The size of some images is unknown (width, height, mime_type, filesize null): the shop lacks the plugin route wc/v3/kph/productfotos or it did not answer.");
  if (notes.length) out.toelichting = notes.join(" ");
  return out;
}
