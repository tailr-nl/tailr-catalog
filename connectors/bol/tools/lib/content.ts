/**
 * Invoer voor productcontent (Product Content API v10, POST /retailer/content/products).
 *
 * bol kent per productgroep (chunk) een eigen lijst attributen; de id's staan in het datamodel
 * van bol en zijn altijd Engels ("Name", "Description", "Brand", "Manufacturer Name"). De
 * connector kent geen vaste lijst: elk attribuut gaat mee zoals het is gegeven. Alleen
 * deze krijgen een behandeling:
 * - EAN: komt uit het veld ean van het product, en wordt altijd meegestuurd.
 * - Name: platte tekst, hooguit 250 tekens.
 * - Description: alleen de HTML-tags die bol toestaat (b br h3 li ol ul p strong), zonder
 *   attributen; de rest gaat eruit. Daarna hooguit 3000 tekens.
 * Merk (Brand) en fabrikant (Manufacturer Name, Address, Email) zijn gewone attributen.
 *
 * Elke fout is invalid_input met een Engelse melding, vóór er iets naar bol gaat.
 */
import { eanOf, type Row } from "./bol";

export const LANGUAGES = ["nl", "nl-BE", "fr", "fr-BE"];
export const MAX_PRODUCTS = 10;
export const NAME_MAX = 250;
export const DESCRIPTION_MAX = 3000;

/** Nodig als bol de EAN nog niet kent (enrichment level 0), volgens het datamodel. */
export const NEW_PRODUCT = ["Name", "Product Classification", "Manufacturer Name", "Manufacturer Address", "Manufacturer Email"];
/** Nodig om gepubliceerd te worden met enrichment level 1 (voor de meeste productgroepen). */
export const LEVEL_1 = ["Brand", "Description"];

const ALLOWED_TAGS = ["b", "br", "h3", "li", "ol", "ul", "p", "strong"];
/** Tags die een blok afsluiten: weg, maar met een spatie, zodat woorden niet aan elkaar plakken. */
const BLOCK = /^(div|section|article|header|footer|h1|h2|h4|h5|h6|table|thead|tbody|tr|td|th|blockquote|pre|hr|dl|dt|dd|figure|figcaption)$/;
/** Tags waarvan ook de inhoud weg moet. */
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|template|noscript|svg|math)\b[\s\S]*?<\/\1\s*>/gi;
const LABEL = /^[A-Z0-9][A-Z0-9 _&-]{0,39}$/;
const URL_RE = /^https?:\/\/[^\s<>"]+$/i;

const given = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

export function languageOf(ctx: any, value: unknown): string {
  if (!given(value)) return "nl";
  const s = String(value).trim();
  const hit = LANGUAGES.find((l) => l.toLowerCase() === s.toLowerCase());
  if (!hit) ctx.fail("invalid_input", `language must be one of ${LANGUAGES.join(", ")} (default nl)`);
  return hit;
}

/**
 * Omschrijving schoonmaken: alleen b br h3 li ol ul p strong, zonder attributen. Andere tags
 * verdwijnen (de tekst erin blijft), script, style en dergelijke met inhoud en al. Een losse <
 * wordt &lt;. removed: de namen van de tags die eruit zijn gehaald.
 */
export function cleanDescription(html: string): { html: string; removed: string[] } {
  const removed = new Set<string>();
  let s = String(html).replace(/\r\n?/g, "\n");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(DROP_WITH_CONTENT, (_m, tag: string) => {
    removed.add(tag.toLowerCase());
    return " ";
  });
  s = s.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, (_m, close: string, tag: string) => {
    const t = tag.toLowerCase();
    if (ALLOWED_TAGS.includes(t)) return t === "br" ? "<br>" : `<${close}${t}>`;
    removed.add(t);
    return BLOCK.test(t) ? " " : "";
  });
  // Wat nog op een tag lijkt maar niet is toegestaan (een losse < of een tag zonder >)
  s = s.replace(/<(?!(\/?(b|h3|li|ol|ul|p|strong)>|br>))/g, "&lt;");
  s = s.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return { html: s, removed: [...removed].sort() };
}

/** Naam: platte tekst zonder tags, op één regel. */
export function cleanName(value: string): string {
  return String(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function valueOf(ctx: any, id: string, v: unknown): Row | null {
  if (!given(v)) return null;
  let value: unknown = v;
  let unit: unknown;
  if (typeof v === "object" && !Array.isArray(v)) {
    value = (v as Row).value;
    unit = (v as Row).unit_id ?? (v as Row).unitId;
    if (!given(value)) return null;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) ctx.fail("invalid_input", `Attribute ${id}: ${value} is not a number bol accepts`);
    value = String(value);
  } else if (typeof value === "boolean") {
    ctx.fail("invalid_input", `Attribute ${id}: give yes/no as the value from the data model (often "Y" or "N"), not true/false`);
  } else if (typeof value !== "string") {
    ctx.fail("invalid_input", `Attribute ${id}: a value must be text or a number, or { value, unit_id }`);
  }
  const s = String(value).trim();
  if (s.length > 10000) ctx.fail("invalid_input", `Attribute ${id}: a value can be at most 10000 characters`);
  const out: Row = { value: s };
  if (given(unit)) {
    const u = String(unit).trim();
    if (u.length > 100) ctx.fail("invalid_input", `Attribute ${id}: unit_id is too long`);
    out.unitId = u;
  }
  return out;
}

/**
 * Attributen als lijst [{ id, values }] voor bol. Invoer: een object { "Brand": "Merk", "Height":
 * { value: "120", unit_id: "unece.unit.CMT" }, "Colour": ["Grijs", "Wit"] }, of de lijst van bol
 * [{ id, values: [{ value, unitId }] }]. Lege waarden vallen weg (skipped).
 */
export function attributesOf(ctx: any, input: unknown, ean: string): { attributes: Row[]; skipped: string[]; removedTags: string[] } {
  const pairs: [string, unknown][] = [];
  if (input === undefined || input === null) {
    // alleen EAN
  } else if (Array.isArray(input)) {
    for (const a of input) {
      if (!a || typeof a !== "object") ctx.fail("invalid_input", "attributes as a list must be [{ id, values }]");
      pairs.push([String((a as Row).id ?? ""), (a as Row).values ?? (a as Row).value]);
    }
  } else if (typeof input === "object") {
    for (const [k, v] of Object.entries(input as Row)) pairs.push([k, v]);
  } else {
    ctx.fail("invalid_input", 'attributes must be an object such as { "Brand": "…", "Description": "…" }, with the attribute ids of the bol data model');
  }

  const seen = new Set<string>();
  const out: Row[] = [{ id: "EAN", values: [{ value: ean }] }];
  const skipped: string[] = [];
  let removedTags: string[] = [];
  for (const [rawId, raw] of pairs) {
    const id = rawId.trim();
    if (!id || id.length > 100) ctx.fail("invalid_input", "Every attribute needs an id of 1 to 100 characters, as in the bol data model (e.g. Name, Description, Brand)");
    if (seen.has(id.toLowerCase())) ctx.fail("invalid_input", `Attribute ${id} is given twice`);
    seen.add(id.toLowerCase());
    if (id.toLowerCase() === "ean") {
      const list = (Array.isArray(raw) ? raw : [raw]).map((v) => valueOf(ctx, id, v)).filter(Boolean) as Row[];
      if (list.some((v) => v.value !== ean)) ctx.fail("invalid_input", `Attribute EAN differs from the ean of the product (${ean}); leave it out, the connector adds it`);
      continue;
    }
    let values = (Array.isArray(raw) ? raw : [raw]).map((v) => valueOf(ctx, id, v)).filter(Boolean) as Row[];
    if (!values.length) {
      skipped.push(id);
      continue;
    }
    if (values.length > 300) ctx.fail("invalid_input", `Attribute ${id}: at most 300 values`);
    if (id === "Name") {
      if (values.length > 1) ctx.fail("invalid_input", "Name takes one value");
      const name = cleanName(values[0].value);
      if (!name) {
        skipped.push(id);
        continue;
      }
      if (name.length > NAME_MAX) ctx.fail("invalid_input", `Name is ${name.length} characters; bol allows at most ${NAME_MAX}`);
      values = [{ value: name }];
    }
    if (id === "Description") {
      if (values.length > 1) ctx.fail("invalid_input", "Description takes one value");
      const clean = cleanDescription(values[0].value);
      removedTags = clean.removed;
      if (!clean.html) {
        skipped.push(id);
        continue;
      }
      if (clean.html.length > DESCRIPTION_MAX) {
        ctx.fail("invalid_input", `Description is ${clean.html.length} characters after cleaning (HTML tags included); bol allows at most ${DESCRIPTION_MAX}`);
      }
      values = [{ value: clean.html }];
    }
    out.push({ id, values });
  }
  if (out.length > 150) ctx.fail("invalid_input", "bol accepts at most 150 attributes per product (EAN included)");
  return { attributes: out, skipped, removedTags };
}

/** Foto's en documenten: [{ url, labels }], labels één of twee uit het datamodel (bijv. FRONT, SIDE). */
export function assetsOf(ctx: any, input: unknown): Row[] {
  if (input === undefined || input === null || input === "") return [];
  if (!Array.isArray(input)) ctx.fail("invalid_input", 'assets must be a list such as [{ "url": "https://…/front.jpg", "labels": ["FRONT"] }]');
  if (input.length > 30) ctx.fail("invalid_input", "bol accepts at most 30 assets per product");
  return input.map((a: unknown, i: number) => {
    if (!a || typeof a !== "object") ctx.fail("invalid_input", `assets[${i}] must be { url, labels }`);
    const url = String((a as Row).url ?? "").trim();
    if (!URL_RE.test(url) || url.length > 2000) ctx.fail("invalid_input", `assets[${i}].url must be a public http(s) URL pointing directly at the file`);
    const raw = (a as Row).labels ?? (a as Row).label;
    const labels = (Array.isArray(raw) ? raw : given(raw) ? String(raw).split(",") : []).map((l: unknown) => String(l).trim().toUpperCase()).filter(Boolean);
    const unique = [...new Set(labels)];
    if (unique.length < 1 || unique.length > 2) ctx.fail("invalid_input", `assets[${i}] needs one or two labels from the bol data model, e.g. FRONT, SIDE, DETAIL`);
    for (const l of unique) if (!LABEL.test(l)) ctx.fail("invalid_input", `assets[${i}]: ${JSON.stringify(l)} is not a label from the bol data model`);
    return { url, labels: unique };
  });
}

/** Eén product uit de invoer, gecontroleerd en in de vorm van bol. */
export function productOf(ctx: any, p: unknown, i: number, language: string): Row {
  if (!p || typeof p !== "object" || Array.isArray(p)) ctx.fail("invalid_input", `products[${i}] must be an object { ean, attributes, assets }`);
  const ean = eanOf(ctx, (p as Row).ean, `products[${i}].ean`);
  const { attributes, skipped, removedTags } = attributesOf(ctx, (p as Row).attributes, ean);
  const assets = assetsOf(ctx, (p as Row).assets);
  if (attributes.length === 1 && !assets.length) ctx.fail("invalid_input", `products[${i}] (${ean}) has nothing to send besides the EAN`);
  const ids = attributes.map((a) => a.id);
  const body: Row = { language, attributes };
  if (assets.length) body.assets = assets;
  return {
    ean,
    body,
    skipped,
    removedTags,
    missingNew: NEW_PRODUCT.filter((id) => !ids.includes(id)),
    missingLevel1: LEVEL_1.filter((id) => !ids.includes(id)),
  };
}
