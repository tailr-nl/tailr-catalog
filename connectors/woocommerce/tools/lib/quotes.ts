import type { Row } from "./orders";

/**
 * Gedeeld door create_quote en get_quote. Beide spreken de route `kph/offerte` aan (onder wc/v3, zodat de
 * WooCommerce-sleutel geldt). Die route komt uit een plug-in van de shop, bovenop een offerteplugin die de status en
 * de adresvelden op de betaalpagina regelt; zie de README.
 */

const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
const AMOUNT = /^\d{1,9}\.\d{2}$/;

/** Het antwoord van de route, beperkt tot bekende velden. Geen klantgegevens. */
export function shapeQuote(d: Row): Row {
  const link = short(d.betaallink, 1000);
  return {
    order_id: Number.isInteger(d.order_id) ? d.order_id : null,
    nummer: short(d.nummer, 40),
    status: short(d.status, 40),
    totaal_incl_btw: typeof d.totaal === "string" && AMOUNT.test(d.totaal) ? d.totaal : null,
    btw: typeof d.btw === "string" && AMOUNT.test(d.btw) ? d.btw : null,
    valuta: short(d.valuta, 3),
    levering: d.levering === "pickup" || d.levering === "delivery" ? d.levering : null,
    omschrijving: short(d.omschrijving, 2000),
    aangemaakt: short(d.aangemaakt, 40),
    betaald: d.betaald === true,
    betaalbaar: d.betaalbaar === true,
    betaallink: d.betaalbaar === true && link && /^https:\/\//.test(link) ? link : null,
    ...(typeof d.bestaand === "boolean" ? { bestaand: d.bestaand } : {}),
  };
}

/** Een fout van de route vertalen. 404 kan ook betekenen dat de plug-in ontbreekt. */
export function failQuote(ctx: any, e: any, what: string): never {
  if (e?.status === 404) ctx.fail("not_found", `${what}, or the shop does not have the plugin that provides wc/v3/kph/offerte`);
  if (e?.status === 501) ctx.fail("not_found", `The shop cannot make quotes: ${String(e?.message ?? "").slice(0, 200)}`);
  if (e?.status === 409) ctx.fail("conflict", "A quote with this operation_id is still being created. Ask again in a moment with the same operation_id.");
  if (e?.status === 400) ctx.fail("invalid_input", `The shop refused: ${String(e?.message ?? "").slice(0, 300)}`);
  throw e;
}
