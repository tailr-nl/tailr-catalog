import { htmlProblem } from "./html";
import type { Row } from "./orders";

/**
 * Gedeeld door list_posts, get_post, save_post en publish_post. Ze spreken de route `kph/berichten` aan (onder wc/v3,
 * zodat de WooCommerce-sleutel geldt). Die route komt niet uit WooCommerce zelf maar uit een plug-in van de shop;
 * zie de README voor wat die moet teruggeven. Berichten zijn de blog van WordPress (posttype post), geen pagina's.
 */

export const TITLE_MAX = 200;
export const CONTENT_MAX = 200_000;
export const EXCERPT_MAX = 1000;
export const SEO_TITLE_MAX = 180;
export const SEO_DESCRIPTION_MAX = 500;
export const FAQ_MAX = 20;
export const FAQ_QUESTION_MAX = 300;
export const FAQ_ANSWER_MAX = 3000;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const LINE_CONTROL = /[\u0000-\u001f\u007f]/;
const ISO = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;

export const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) ? value : null);

/** Een positief geheel getal (id). */
export function postId(ctx: any, value: unknown, name = "id"): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 2_000_000_000) ctx.fail("invalid_input", `${name} must be a whole number from 1`);
  return value as number;
}

/** Tekst op één regel; undefined = niet meegegeven. */
export function line(ctx: any, value: unknown, name: string, max: number, allowEmpty = true): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") ctx.fail("invalid_input", `${name} must be text`);
  const v = (value as string).trim();
  if (!allowEmpty && v === "") ctx.fail("invalid_input", `${name} must not be empty`);
  if (LINE_CONTROL.test(v)) ctx.fail("invalid_input", `${name} must be a single line without control characters`);
  if (v.length > max) ctx.fail("invalid_input", `${name} is ${v.length} characters; at most ${max}`);
  return v;
}

/** Tekst over meer regels (inhoud, samenvatting). */
export function block(ctx: any, value: unknown, name: string, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") ctx.fail("invalid_input", `${name} must be text`);
  const v = value as string;
  if (CONTROL.test(v)) ctx.fail("invalid_input", `${name} contains control characters`);
  if (v.length > max) ctx.fail("invalid_input", `${name} is ${v.length} characters; at most ${max}`);
  allowedHtml(ctx, v, name);
  return v;
}

function allowedHtml(ctx: any, html: string, name: string): void {
  const problem = htmlProblem(html);
  if (problem) ctx.fail("invalid_input", `${name} may only contain normal formatting, images and links; not allowed: ${problem}`);
}

/** Een tijdstip in ISO 8601 dat in de toekomst ligt (bij status future). */
export function futureDate(ctx: any, value: unknown, now = Date.now()): string {
  if (typeof value !== "string" || !ISO.test(value.trim())) ctx.fail("invalid_input", "date must be ISO 8601, e.g. 2027-01-15T09:00:00+01:00 (without an offset the shop's time zone applies)");
  const v = (value as string).trim();
  // Zonder tijdzone rekent de shop in zijn eigen tijdzone; hier alleen een ruwe controle (marge van een dag).
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(v);
  const t = Date.parse(hasZone ? v.replace(" ", "T") : `${v.replace(" ", "T")}Z`);
  if (Number.isNaN(t)) ctx.fail("invalid_input", "date is not a valid date");
  if (t < now + (hasZone ? 60_000 : -86_400_000)) ctx.fail("invalid_input", "date must be in the future; publish now with publish_post");
  if (t > now + 2 * 366 * 86_400_000) ctx.fail("invalid_input", "date is more than two years ahead");
  return v;
}

/** Een FAQ-lijst [{ question, answer }] naar de vorm van de route [{ vraag, antwoord }]. [] = weghalen. */
export function faqList(ctx: any, value: unknown): Row[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) ctx.fail("invalid_input", "faq must be a list of { question, answer } ([] removes the FAQ)");
  const list = value as unknown[];
  if (list.length > FAQ_MAX) ctx.fail("invalid_input", `faq has ${list.length} questions; at most ${FAQ_MAX}`);
  return list.map((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) ctx.fail("invalid_input", `faq[${i}] must be { question, answer }`);
    const r = item as Row;
    const vraag = typeof r.question === "string" ? r.question.trim() : "";
    const antwoord = typeof r.answer === "string" ? r.answer.trim() : "";
    if (!vraag || !antwoord) ctx.fail("invalid_input", `faq[${i}] needs both question and answer`);
    if (LINE_CONTROL.test(vraag)) ctx.fail("invalid_input", `faq[${i}].question must be a single line`);
    if (CONTROL.test(antwoord)) ctx.fail("invalid_input", `faq[${i}].answer contains control characters`);
    if (vraag.length > FAQ_QUESTION_MAX) ctx.fail("invalid_input", `faq[${i}].question is ${vraag.length} characters; at most ${FAQ_QUESTION_MAX}`);
    if (antwoord.length > FAQ_ANSWER_MAX) ctx.fail("invalid_input", `faq[${i}].answer is ${antwoord.length} characters; at most ${FAQ_ANSWER_MAX}`);
    allowedHtml(ctx, antwoord, `faq[${i}].answer`);
    return { vraag, antwoord };
  });
}

/** FAQ uit de route, beperkt tot bekende velden. */
export function shapeFaqItems(value: unknown): Row[] {
  return (Array.isArray(value) ? value : [])
    .filter((r: unknown) => r && typeof r === "object")
    .slice(0, FAQ_MAX)
    .map((r: Row) => ({ vraag: short(r.vraag, FAQ_QUESTION_MAX) ?? "", antwoord: short(r.antwoord, FAQ_ANSWER_MAX) ?? "" }))
    .filter((r) => r.vraag && r.antwoord);
}

/** Eén bericht zoals in de lijst (zonder inhoud). */
export function shapePost(d: Row): Row {
  const image = d.afbeelding && typeof d.afbeelding === "object"
    ? { id: num(d.afbeelding.id), url: short(d.afbeelding.url, 1000), alt: short(d.afbeelding.alt, 300) ?? "" }
    : null;
  return {
    id: num(d.id),
    titel: short(d.titel, 400) ?? "",
    slug: short(d.slug, 200) ?? "",
    status: short(d.status, 20),
    datum: short(d.datum, 40),
    datum_gmt: short(d.datum_gmt, 40),
    gewijzigd: short(d.gewijzigd, 40),
    link: short(d.link, 1000),
    samenvatting: short(d.samenvatting, 2000) ?? "",
    samenvatting_eigen: d.samenvatting_eigen === true,
    categorieen: (Array.isArray(d.categorieen) ? d.categorieen : [])
      .filter((c: unknown) => c && typeof c === "object")
      .slice(0, 20)
      .map((c: Row) => ({ id: num(c.id), naam: short(c.naam, 200), slug: short(c.slug, 200) })),
    afbeelding: image,
    bron: d.bron && typeof d.bron === "object" ? { naam: short(d.bron.naam, 40), id: short(d.bron.id, 100) } : null,
  };
}

/** Eén bericht met inhoud, SEO-velden en FAQ (get_post, save_post, publish_post). */
export function shapeFullPost(d: Row): Row {
  const out: Row = {
    ...shapePost(d),
    inhoud: typeof d.inhoud === "string" ? d.inhoud.slice(0, CONTENT_MAX) : "",
    seo: {
      titel: short(d.seo?.titel, SEO_TITLE_MAX) ?? "",
      omschrijving: short(d.seo?.omschrijving, SEO_DESCRIPTION_MAX) ?? "",
    },
    faq: { vragen: shapeFaqItems(d.faq?.vragen), tonen: d.faq?.tonen === true },
    beheer_url: short(d.beheer_url, 500),
  };
  for (const k of ["aangemaakt", "bestaand", "gepubliceerd", "al_gepubliceerd"]) {
    if (typeof d[k] === "boolean") out[k] = d[k];
  }
  return out;
}

/** Een fout van de route vertalen. 404 kan ook betekenen dat de plug-in ontbreekt. */
export function failPost(ctx: any, e: any, what: string): never {
  const msg = String(e?.message ?? "").slice(0, 300);
  if (e?.status === 404) ctx.fail("not_found", `${what}, or the shop does not have the plugin that provides wc/v3/kph/berichten`);
  if (e?.status === 409) ctx.fail("conflict", `The shop refused: ${msg}`);
  if (e?.status === 400) ctx.fail("invalid_input", `The shop refused: ${msg}`);
  throw e;
}
