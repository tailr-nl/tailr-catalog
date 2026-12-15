type Row = Record<string, any>;

/**
 * De productgegevens van de Krabpalen-werkplek naar één product schrijven: gewicht, afmetingen,
 * voorraadstatus, eigenschappen (`attributes`), de eigenschappentabel (`specs`) en de gekoppelde
 * producten (`upsell_ids`, `cross_sell_ids`, `visual_upsells`). Alleen meegegeven velden gaan naar de
 * shop; weglaten laat ze staan. Het schrijf-tegenstuk van wat get_product leest.
 *
 * Eén verzoek, bewust POST /products/<id> (zoals update_product_content): PUT /products/{id} is het
 * verzoek van update_product. Daarvoor één GET van het product (huidige eigenschappen, huidige vorm van
 * de meta, manage_stock) en daarna één GET om terug te lezen.
 *
 * Vormen die het REST-schema van WooCommerce (get_item_schema, class-wc-rest-products-v2-controller)
 * verwacht, en die de nagebootste winkel in tests/ ook afdwingt:
 * - weight: tekst ("20"), geen getal; dimensions: { length, width, height } als tekst;
 * - upsell_ids en cross_sell_ids: lijst van gehele getallen;
 * - attributes: lijst van { id?, name, position, visible, variation, options: [tekst] }; de lijst
 *   VERVANGT alle eigenschappen van het product. Bij een globale eigenschap (id > 0) zijn de options
 *   termnamen en telt de id; een eigenschap zonder id is een eigen eigenschap van dit product;
 * - stock_status: instock, outofstock of onbackorder.
 *
 * `specs` en `visual_upsells` komen niet uit het REST-schema maar zijn meta van de winkel
 * (`_kph_specs_order`, `_kph_specs_dimension_label`, `_kph_specs_note`, `_wcvu_extra_product_ids`,
 * `_wcvu_similar_product_ids`). Ze gaan via meta_data: [{ key, value }], de route die WooCommerce zelf
 * heeft; een plug-inroute is niet nodig. De opslagvorm van een bestaande waarde (lijst of tekst met
 * komma's, ids als tekst of getal) wordt nagebootst; alleen waar de meta nog niet bestaat is de
 * standaard een lijst met ids als tekst, zoals een selectieveld van WordPress ze bewaart.
 *
 * Na het schrijven leest de functie het product opnieuw; wijkt iets af van wat is gevraagd, dan
 * ctx.fail("source_error", ...) met de velden die niet zijn overgenomen.
 */

const MAX_LINKED = 100;
const MAX_ATTRIBUTES = 100;
const MAX_OPTIONS = 100;
const STOCK = new Set(["instock", "outofstock", "onbackorder"]);

const META = {
  order: "_kph_specs_order",
  label: "_kph_specs_dimension_label",
  note: "_kph_specs_note",
  extras: "_wcvu_extra_product_ids",
  similar: "_wcvu_similar_product_ids",
};

const decode = (s: string) =>
  s
    .replace(/&#0*39;|&#x0*27;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const norm = (s: unknown) => decode(String(s ?? "")).trim().replace(/\s+/g, " ").toLocaleLowerCase("nl");

const isObj = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);

/** Een decimaal getal als tekst ("" = leeg). Getallen mogen, het schema wil tekst. */
function decimal(v: unknown, name: string, ctx: any): string {
  const t = typeof v === "number" && Number.isFinite(v) ? String(v) : v;
  if (typeof t !== "string") ctx.fail("invalid_input", `${name} must be a number as text, e.g. "20" or "58.5" ("" clears it; leave it out to keep it)`);
  const s = (t as string).trim();
  if (s !== "" && !/^\d{1,9}(\.\d{1,4})?$/.test(s)) ctx.fail("invalid_input", `${name} must be a plain number with a dot as decimal separator, e.g. "58.5", not ${JSON.stringify(t)}`);
  return s;
}

function idList(v: unknown, name: string, self: number, ctx: any): number[] {
  if (!Array.isArray(v)) ctx.fail("invalid_input", `${name} must be a list of product ids, e.g. [11, 12] ([] clears it)`);
  const list = v as unknown[];
  if (list.length > MAX_LINKED) ctx.fail("invalid_input", `${name} has too many products: at most ${MAX_LINKED}`);
  const out: number[] = [];
  list.forEach((x, i) => {
    const n = typeof x === "string" && /^\d{1,10}$/.test(x.trim()) ? Number(x.trim()) : x;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 2_000_000_000) ctx.fail("invalid_input", `${name}[${i}] must be a product id (whole number from 1)`);
    if (n === self) ctx.fail("invalid_input", `${name} cannot contain the product itself (${self})`);
    if (out.includes(n as number)) ctx.fail("invalid_input", `${name} contains product ${n} twice`);
    out.push(n as number);
  });
  return out;
}

/** Product-ids uit een meta-waarde: een lijst, "1,2,3", een JSON-lijst als tekst, of één id. */
function metaIds(value: unknown): number[] {
  let list: unknown[] = [];
  if (Array.isArray(value)) list = value;
  else if (typeof value === "number") list = [value];
  else if (typeof value === "string") {
    const text = value.trim();
    if (text.startsWith("[")) {
      try {
        const p = JSON.parse(text);
        if (Array.isArray(p)) list = p;
      } catch {
        /* geen JSON */
      }
    } else list = text.split(/[\s,;]+/);
  }
  const out: number[] = [];
  for (const v of list) {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Een lijst teksten uit een meta-waarde: een lijst, of tekst met komma's. */
function metaTexts(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((x) => String(x));
  if (typeof value === "string" && value.trim() !== "") return value.split(",").map((x) => x.trim());
  return [];
}

/** Ids in dezelfde opslagvorm als de bestaande waarde. */
function shapeIds(existing: unknown, list: number[]): unknown {
  if (typeof existing === "string") return existing.trim().startsWith("[") ? JSON.stringify(list) : list.join(",");
  if (Array.isArray(existing) && existing.length && typeof existing[0] === "number") return list;
  return list.map(String);
}

function shapeTexts(existing: unknown, list: string[]): unknown {
  return typeof existing === "string" ? list.join(",") : list;
}

const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const num = (s: unknown) => (typeof s === "string" && s.trim() !== "" ? Number(s) : null);

export default async function updateProductDetails(args: Row, ctx: any) {
  const id = args.id;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || id > 2_000_000_000) ctx.fail("invalid_input", "id must be a whole number from 1 to 2000000000");

  const given = (v: unknown) => v !== undefined && v !== null;

  // ---- Invoer controleren, voordat er iets naar de shop gaat ----
  let weight: string | undefined;
  if (given(args.weight)) weight = decimal(args.weight, "weight", ctx);

  let dims: Row | undefined;
  if (given(args.dimensions)) {
    if (!isObj(args.dimensions)) ctx.fail("invalid_input", 'dimensions must be an object { length, width, height }, each as text, e.g. { "length": "58", "width": "68", "height": "160" }');
    dims = {};
    for (const k of Object.keys(args.dimensions)) {
      if (!["length", "width", "height"].includes(k)) ctx.fail("invalid_input", `dimensions has no field "${k}": use length, width and height`);
      if (given(args.dimensions[k])) dims[k] = decimal(args.dimensions[k], `dimensions.${k}`, ctx);
    }
    if (!Object.keys(dims).length) dims = undefined;
  }

  let stock: string | undefined;
  if (given(args.stock_status)) {
    if (typeof args.stock_status !== "string" || !STOCK.has(args.stock_status)) ctx.fail("invalid_input", "stock_status must be instock, outofstock or onbackorder");
    stock = args.stock_status;
  }

  const upsell = given(args.upsell_ids) ? idList(args.upsell_ids, "upsell_ids", id, ctx) : undefined;
  const cross = given(args.cross_sell_ids) ? idList(args.cross_sell_ids, "cross_sell_ids", id, ctx) : undefined;

  let extras: number[] | undefined;
  let similar: number[] | undefined;
  if (given(args.visual_upsells)) {
    const v = args.visual_upsells;
    if (!isObj(v)) ctx.fail("invalid_input", "visual_upsells must be an object { extras: [ids], alternatives: [ids] }");
    for (const k of Object.keys(v)) if (k !== "extras" && k !== "alternatives") ctx.fail("invalid_input", `visual_upsells has no field "${k}": use extras and alternatives`);
    if (given(v.extras)) extras = idList(v.extras, "visual_upsells.extras", id, ctx);
    if (given(v.alternatives)) similar = idList(v.alternatives, "visual_upsells.alternatives", id, ctx);
    if (extras && similar) {
      const both = extras.filter((x) => similar!.includes(x));
      if (both.length) ctx.fail("invalid_input", `Product ${both[0]} is both an extra and an alternative: choose one`);
    }
  }

  let specOrder: string[] | undefined;
  let specLabel: string | undefined;
  let specNote: string | undefined;
  if (given(args.specs)) {
    const s = args.specs;
    if (!isObj(s)) ctx.fail("invalid_input", "specs must be an object { order: [keys], dimension_label, note }");
    for (const k of Object.keys(s)) if (!["order", "dimension_label", "note"].includes(k)) ctx.fail("invalid_input", `specs has no field "${k}": use order, dimension_label and note`);
    if (given(s.order)) {
      if (!Array.isArray(s.order) || s.order.length > 100 || s.order.some((x: unknown) => typeof x !== "string" || !x.trim() || x.length > 200 || x.includes(","))) {
        ctx.fail("invalid_input", 'specs.order must be a list of row keys as text, e.g. ["attribute_pa_materiaal", "dimensions", "weight"] (no commas, at most 100) ([] clears it)');
      }
      if (new Set(s.order).size !== s.order.length) ctx.fail("invalid_input", "specs.order lists a row twice");
      specOrder = s.order.map((x: string) => x.trim());
    }
    for (const [k, max] of [["dimension_label", 200], ["note", 2000]] as const) {
      if (!given(s[k])) continue;
      if (typeof s[k] !== "string" || s[k].length > max) ctx.fail("invalid_input", `specs.${k} must be text of at most ${max} characters ("" clears it)`);
    }
    if (given(s.dimension_label)) specLabel = s.dimension_label;
    if (given(s.note)) specNote = s.note;
  }

  const attrsIn = args.attributes;
  if (given(attrsIn)) {
    if (!Array.isArray(attrsIn) || attrsIn.length > MAX_ATTRIBUTES) ctx.fail("invalid_input", `attributes must be a list of { name, options, visible? } with at most ${MAX_ATTRIBUTES} items ([] removes all attributes)`);
    (attrsIn as unknown[]).forEach((a, i) => {
      if (!isObj(a)) ctx.fail("invalid_input", `attributes[${i}] must be an object { name, options: [text], visible?, variation?, id? }`);
      const at = a as Row;
      if (typeof at.name !== "string" || !at.name.trim() || at.name.length > 200) ctx.fail("invalid_input", `attributes[${i}].name must be text of 1 to 200 characters`);
      if (!Array.isArray(at.options) || !at.options.length || at.options.length > MAX_OPTIONS || at.options.some((o: unknown) => typeof o !== "string" || !o.trim() || o.length > 200)) {
        ctx.fail("invalid_input", `attributes[${i}].options must be a list of 1 to ${MAX_OPTIONS} texts, e.g. ["Berkenstammen", "Steigerhout"]`);
      }
      for (const k of ["visible", "variation"]) if (given(at[k]) && typeof at[k] !== "boolean") ctx.fail("invalid_input", `attributes[${i}].${k} must be true or false`);
      if (given(at.id) && (typeof at.id !== "number" || !Number.isInteger(at.id) || at.id < 0)) ctx.fail("invalid_input", `attributes[${i}].id must be a whole number (0 or leave out for an own attribute)`);
    });
    const seen = new Set<string>();
    for (const a of attrsIn as Row[]) {
      const key = given(a.id) && a.id > 0 ? `#${a.id}` : norm(a.name);
      if (seen.has(key)) ctx.fail("invalid_input", `attributes lists "${a.name}" twice`);
      seen.add(key);
    }
  }

  if (
    weight === undefined && !dims && stock === undefined && !given(attrsIn) && upsell === undefined && cross === undefined &&
    extras === undefined && similar === undefined && specOrder === undefined && specLabel === undefined && specNote === undefined
  ) {
    ctx.fail("invalid_input", "Nothing to change: give weight, dimensions, stock_status, attributes, specs, upsell_ids, cross_sell_ids and/or visual_upsells");
  }

  // ---- Het product nu ----
  const read = async (): Promise<Row> => {
    try {
      return (await ctx.request({ method: "GET", path: `/products/${id}` })).data ?? {};
    } catch (e: any) {
      if (e?.status === 404 || e?.data?.code === "woocommerce_rest_product_invalid_id") ctx.fail("not_found", `No product with id ${id}`);
      throw e;
    }
  };
  const before = await read();
  const metaOf = (p: Row) => {
    const m = new Map<string, unknown>();
    for (const x of Array.isArray(p.meta_data) ? p.meta_data : []) if (x && typeof x.key === "string") m.set(x.key, x.value);
    return m;
  };
  const metaBefore = metaOf(before);

  if (stock !== undefined && before.manage_stock === true && before.stock_status !== stock) {
    ctx.fail("invalid_input", "This product manages its stock: WooCommerce derives stock_status from stock_quantity. Change the quantity with update_product, or switch off manage_stock there first");
  }

  // ---- Wat naar de shop gaat ----
  const body: Row = {};
  if (weight !== undefined) body.weight = weight;
  if (dims) body.dimensions = dims;
  if (stock !== undefined) body.stock_status = stock;
  if (upsell) body.upsell_ids = upsell;
  if (cross) body.cross_sell_ids = cross;

  let wantAttrs: Row[] | undefined;
  if (given(attrsIn)) {
    const current: Row[] = Array.isArray(before.attributes) ? before.attributes : [];
    wantAttrs = (attrsIn as Row[]).map((a, i) => {
      const hit = current.find((c) => (given(a.id) && a.id > 0 ? c.id === a.id : norm(c.name) === norm(a.name)));
      const gid = given(a.id) ? a.id : hit?.id ?? 0;
      return {
        ...(gid > 0 ? { id: gid } : {}),
        name: gid > 0 && hit ? hit.name : a.name.trim(),
        position: i,
        visible: given(a.visible) ? a.visible : hit ? !!hit.visible : true,
        variation: given(a.variation) ? a.variation : hit ? !!hit.variation : false,
        options: a.options.map((o: string) => o.trim()),
      };
    });
    body.attributes = wantAttrs;
  }

  const metaWrites: Row[] = [];
  const addMeta = (key: string, value: unknown) => metaWrites.push({ key, value });
  if (specOrder !== undefined) addMeta(META.order, shapeTexts(metaBefore.get(META.order), specOrder));
  if (specLabel !== undefined) addMeta(META.label, specLabel);
  if (specNote !== undefined) addMeta(META.note, specNote);
  if (extras !== undefined) addMeta(META.extras, shapeIds(metaBefore.get(META.extras), extras));
  if (similar !== undefined) addMeta(META.similar, shapeIds(metaBefore.get(META.similar), similar));
  if (metaWrites.length) body.meta_data = metaWrites;

  try {
    await ctx.request({ method: "POST", path: `/products/${id}`, body });
  } catch (e: any) {
    if (e?.status === 404 || e?.data?.code === "woocommerce_rest_product_invalid_id") ctx.fail("not_found", `No product with id ${id}`);
    throw e;
  }

  // ---- Terugleggen: staat het nu echt zo in de winkel? ----
  const after = await read();
  const meta = metaOf(after);
  const bad: string[] = [];

  if (weight !== undefined && num(after.weight) !== num(weight)) bad.push(`weight (now ${JSON.stringify(after.weight ?? null)})`);
  if (dims) {
    for (const k of Object.keys(dims)) {
      if (num(after.dimensions?.[k]) !== num(dims[k])) bad.push(`dimensions.${k} (now ${JSON.stringify(after.dimensions?.[k] ?? null)})`);
    }
  }
  if (stock !== undefined && after.stock_status !== stock) bad.push(`stock_status (now ${JSON.stringify(after.stock_status ?? null)})`);
  if (upsell && !same(metaIds(after.upsell_ids), upsell)) bad.push(`upsell_ids (now ${JSON.stringify(after.upsell_ids ?? null)})`);
  if (cross && !same(metaIds(after.cross_sell_ids), cross)) bad.push(`cross_sell_ids (now ${JSON.stringify(after.cross_sell_ids ?? null)})`);
  if (specOrder !== undefined && !same(metaTexts(meta.get(META.order)), specOrder)) bad.push("specs.order");
  if (specLabel !== undefined && String(meta.get(META.label) ?? "") !== specLabel) bad.push("specs.dimension_label");
  if (specNote !== undefined && String(meta.get(META.note) ?? "") !== specNote) bad.push("specs.note");
  if (extras !== undefined && !same(metaIds(meta.get(META.extras)), extras)) bad.push("visual_upsells.extras");
  if (similar !== undefined && !same(metaIds(meta.get(META.similar)), similar)) bad.push("visual_upsells.alternatives");
  if (wantAttrs) {
    const got: Row[] = Array.isArray(after.attributes) ? after.attributes : [];
    const ok =
      got.length === wantAttrs.length &&
      wantAttrs.every((w, i) => {
        const g = got[i] ?? {};
        if (w.id ? g.id !== w.id : norm(g.name) !== norm(w.name)) return false;
        if (!!g.visible !== w.visible) return false;
        const a = (Array.isArray(g.options) ? g.options : []).map(norm).sort();
        const b = w.options.map(norm).sort();
        return same(a, b);
      });
    if (!ok) bad.push(`attributes (now: ${got.map((g) => `${g.name}=${(g.options ?? []).join("|")}`).join("; ") || "none"})`);
  }

  if (bad.length) {
    ctx.fail("source_error", `The shop did not apply: ${bad.join(", ")}. Other fields may have been saved; check the product with get_product`);
  }

  const out: Row = {
    id: Number.isInteger(after.id) ? after.id : id,
    weight: typeof after.weight === "string" && after.weight !== "" ? after.weight : null,
    dimensions: {
      length: after.dimensions?.length || null,
      width: after.dimensions?.width || null,
      height: after.dimensions?.height || null,
    },
    stock_status: typeof after.stock_status === "string" ? after.stock_status : null,
    attributes: (Array.isArray(after.attributes) ? after.attributes : []).map((a: Row) => ({
      id: a.id ?? 0,
      name: typeof a.name === "string" ? decode(a.name) : null,
      options: Array.isArray(a.options) ? a.options.map((o: unknown) => decode(String(o))) : [],
      visible: !!a.visible,
      variation: !!a.variation,
    })),
    upsell_ids: metaIds(after.upsell_ids),
    cross_sell_ids: metaIds(after.cross_sell_ids),
    specs: {
      order: metaTexts(meta.get(META.order)),
      dimension_label: meta.has(META.label) ? String(meta.get(META.label) ?? "") : null,
      note: meta.has(META.note) ? String(meta.get(META.note) ?? "") : null,
    },
    visual_upsells: { extras: metaIds(meta.get(META.extras)), alternatives: metaIds(meta.get(META.similar)) },
    date_modified: typeof after.date_modified === "string" ? after.date_modified : null,
  };
  return out;
}
