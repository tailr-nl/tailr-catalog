import type { Row } from "./orders";
import { FAQ_MAX, shapeFaqItems } from "./posts";

/**
 * Gedeeld door get_seo en set_seo. Beide spreken de route `kph/seo` aan (onder wc/v3, zodat de
 * WooCommerce-sleutel geldt). Die route komt niet uit WooCommerce zelf maar uit een plug-in van de
 * shop; zie de README voor wat die moet teruggeven.
 */

export const TITLE_MAX = 180;
export const DESCRIPTION_MAX = 500;
const PATH = /^\/[^\s?#]{0,1023}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

/** De aanwijzing van de pagina: path, of type + id. Geeft de query voor de route. */
export function target(ctx: any, args: Row): Row {
  const hasPath = args.path !== undefined && args.path !== null && args.path !== "";
  const hasId = args.id !== undefined && args.id !== null;
  if (hasPath && (hasId || args.type)) ctx.fail("invalid_input", "Give either path, or type with id, not both");
  if (hasPath) {
    if (typeof args.path !== "string" || !PATH.test(args.path)) ctx.fail("invalid_input", 'path must be a path on the shop that starts with "/", such as /product/name/');
    return { path: args.path };
  }
  if (args.type !== "post" && args.type !== "term") ctx.fail("invalid_input", "type must be post (page, post or product) or term (category), or give path");
  if (typeof args.id !== "number" || !Number.isInteger(args.id) || args.id < 1 || args.id > 2_000_000_000) ctx.fail("invalid_input", "id must be a whole number from 1");
  return { type: args.type, id: args.id };
}

export function text(ctx: any, value: unknown, name: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") ctx.fail("invalid_input", `${name} must be text ("" removes the shop's own value)`);
  const v = (value as string).trim();
  if (CONTROL.test(v)) ctx.fail("invalid_input", `${name} must be a single line without control characters`);
  if (v.length > max) ctx.fail("invalid_input", `${name} is ${v.length} characters; at most ${max} (Google shows about ${name === "title" ? 60 : 155})`);
  return v;
}

const short = (value: unknown, limit: number): string | null => (typeof value === "string" ? value.slice(0, limit) : null);

/** Het antwoord van de route, beperkt tot bekende velden. */
export function shape(d: Row): Row {
  const field = (f: Row | undefined) => ({
    eigen: short(f?.eigen, DESCRIPTION_MAX) ?? "",
    bron: short(f?.bron, 20),
    rank_math: short(f?.rank_math, DESCRIPTION_MAX) ?? "",
  });
  const out: Row = {
    type: d.type === "term" ? "term" : "post",
    id: Number(d.id) || null,
    soort: short(d.soort, 40),
    naam: short(d.naam, 300),
    url: short(d.url, 1000),
    pad: short(d.pad, 1000),
    titel_nu: short(d.nu?.titel, 400) ?? "",
    omschrijving_nu: short(d.nu?.omschrijving, 800) ?? "",
    titel: field(d.velden?.titel),
    omschrijving: field(d.velden?.omschrijving),
    max: { titel: TITLE_MAX, omschrijving: DESCRIPTION_MAX },
    advies: { titel: 60, omschrijving: 155 },
  };
  // FAQ (sinds 0.18.0, KPH SEO 0.5.0): null bij een categorie van de blog, waar geen FAQ kan.
  out.faq = d.faq && typeof d.faq === "object"
    ? {
        vragen: shapeFaqItems(d.faq.vragen),
        tonen: d.faq.tonen === true,
        bron: ["eigen", "rank_math", "geen"].includes(d.faq.bron) ? d.faq.bron : null,
        rank_math: shapeFaqItems(d.faq.rank_math),
        max: FAQ_MAX,
      }
    : null;
  if (d.was && typeof d.was === "object") out.was = { titel: short(d.was.titel, 400) ?? "", omschrijving: short(d.was.omschrijving, 800) ?? "" };
  if (typeof d.gewijzigd === "boolean") out.gewijzigd = d.gewijzigd;
  return out;
}

/** Een fout van de route vertalen. 404 kan ook betekenen dat de plug-in ontbreekt. */
export function fail(ctx: any, e: any, what: Row): never {
  const where = what.path ?? `${what.type} ${what.id}`;
  if (e?.status === 404) ctx.fail("not_found", `Nothing found for ${where}, or the shop does not have the plugin that provides wc/v3/kph/seo`);
  if (e?.status === 400) ctx.fail("invalid_input", `The shop refused ${where}: ${String(e?.message ?? "check type, id or path, and the length of the texts").slice(0, 300)}`);
  throw e;
}
