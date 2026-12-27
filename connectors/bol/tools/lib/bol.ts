/**
 * Gedeelde hulpfuncties voor de bol-connector (Retailer API v10, Offer API v11).
 *
 * De versie van de API kies je bij bol met de Accept-header. De koppeling stuurt standaard
 * application/vnd.retailer.v10+json mee; de aanbiedingen (Offer API v11) vragen v11, en die
 * header geven de code-functies per verzoek mee.
 *
 * bol geeft fouten als application/problem+json: { type, title, status, detail, violations[] }.
 * ctx.request gooit bij een fout een uitzondering met status (HTTP), data (het antwoord) en
 * soms headers; rethrow maakt daar een standaardfout van Tailr Core van.
 */

export type Row = Record<string, any>;

export const V10 = "application/vnd.retailer.v10+json";
export const V11 = "application/vnd.retailer.v11+json";
/** Economic Operators API v1 en Delivery Promise API v1 hebben een eigen mediatype. */
export const EO_V1 = "application/vnd.economic-operator.v1+json";
export const DP_V1 = "application/vnd.delivery-promise.v1+json";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EAN = /^[0-9]{8,14}$/;
const OFFER_ID = /^[0-9A-Za-z-]{1,64}$/;
const INVOICE_ID = /^[0-9]{1,20}$/;

/** Een geheel getal binnen grenzen, of de standaard. */
export function intIn(ctx: any, value: unknown, name: string, min: number, max: number, dflt: number): number {
  if (value === undefined || value === null || value === "") return dflt;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) ctx.fail("invalid_input", `${name} must be a whole number from ${min} to ${max}`);
  return n;
}

/** Ja of nee; undefined als niets is gegeven. */
export function boolOf(ctx: any, value: unknown, name: string): boolean | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  ctx.fail("invalid_input", `${name} must be true or false`);
}

/** Een waarde uit een vaste lijst (hoofdletters maken niet uit), of de standaard. */
export function oneOf(ctx: any, value: unknown, name: string, allowed: string[], dflt: string): string {
  if (value === undefined || value === null || value === "") return dflt;
  const s = String(value).trim().toUpperCase();
  if (!allowed.includes(s)) ctx.fail("invalid_input", `${name} must be one of ${allowed.join(", ")}`);
  return s;
}

/** Datum JJJJ-MM-DD, die ook echt bestaat. */
export function dateOf(ctx: any, value: unknown, name: string): string {
  const s = String(value ?? "").trim();
  if (!DATE.test(s) || Number.isNaN(Date.parse(s + "T00:00:00Z")) || new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s) {
    ctx.fail("invalid_input", `${name} must be a date YYYY-MM-DD`);
  }
  return s;
}

/** EAN (ook GTIN-8 tot GTIN-14): alleen cijfers. */
export function eanOf(ctx: any, value: unknown, name = "ean"): string {
  const s = String(value ?? "").trim();
  if (!EAN.test(s)) ctx.fail("invalid_input", `${name} must be an EAN: 8 to 14 digits`);
  return s;
}

/** Het offerId van bol (een UUID). Geen andere tekens, zodat het pad niet kan veranderen. */
export function offerIdOf(ctx: any, value: unknown): string {
  const s = String(value ?? "").trim();
  if (!OFFER_ID.test(s)) ctx.fail("invalid_input", "offer_id must be the offerId of an offer (a UUID), see list_offers");
  return s;
}

/** Het factuurnummer van bol: alleen cijfers. */
export function invoiceIdOf(ctx: any, value: unknown): string {
  const s = String(value ?? "").trim();
  if (!INVOICE_ID.test(s)) ctx.fail("invalid_input", "invoice_id must be the invoiceId from list_invoices (digits only)");
  return s;
}

/** Een veld van een header, ongeacht hoofdletters (bol wisselt dat per endpoint). */
function headerOf(headers: unknown, name: string): string | undefined {
  if (!headers) return undefined;
  if (typeof (headers as any).get === "function") return (headers as any).get(name) ?? undefined;
  const wanted = name.toLowerCase();
  for (const [k, v] of Object.entries(headers as Row)) if (k.toLowerCase() === wanted) return String(v);
  return undefined;
}

/** De melding van bol: detail, met de velden die niet klopten (violations). */
function problemOf(e: any): string {
  const d = e?.data ?? {};
  const parts: string[] = [];
  const main = d.detail ?? d.title ?? e?.message;
  if (main) parts.push(String(main));
  if (Array.isArray(d.violations)) {
    for (const v of d.violations.slice(0, 5)) parts.push(`${v?.name ?? "?"}: ${v?.reason ?? ""}`.trim());
  }
  return parts.join("; ").slice(0, 500) || "unknown error";
}

/**
 * Fout van bol doorgeven als standaardfout, met uitleg bij de bekende gevallen. conflict is de
 * melding bij een 409 (bijv. een gelijktijdige wijziging van dezelfde aanbieding).
 */
export function rethrow(ctx: any, e: any, conflict?: string): never {
  const status = Number(e?.status ?? 0);
  const msg = problemOf(e);
  if (status === 429 || e?.code === "rate_limited") {
    const wait = headerOf(e?.headers, "retry-after") ?? headerOf(e?.headers, "x-ratelimit-reset");
    const remaining = headerOf(e?.headers, "x-ratelimit-remaining");
    const limit = headerOf(e?.headers, "x-ratelimit-limit");
    const info = [limit ? `limit ${limit}` : "", remaining !== undefined ? `remaining ${remaining}` : "", wait ? `reset in ${wait} s` : ""].filter(Boolean).join(", ");
    ctx.fail("rate_limited", `bol rate limit reached for this endpoint${info ? ` (${info})` : ""}. Wait${wait ? ` ${wait} seconds` : " a minute"} and try again; do not repeat the call in a loop.`);
  }
  if (status === 401) ctx.fail("source_auth_failed", `bol refused the login. Check the client id and secret of this connection (Seller Dashboard, API settings). bol: ${msg}`);
  if (status === 403) ctx.fail("source_auth_failed", `bol refused access. The API credentials need access to this part of the Retailer API. bol: ${msg}`);
  if (status === 404) ctx.fail("not_found", `Not found at bol: ${msg}`);
  if (status === 409) ctx.fail("conflict", `${conflict ?? "bol reports a conflict with the current state"}. bol: ${msg}`);
  if (status === 400 || status === 406 || status === 415 || status === 422) ctx.fail("invalid_input", `bol refused the request: ${msg}`);
  throw e;
}

/** Een GET naar bol, met de Accept-header van de gevraagde versie. */
export async function get(ctx: any, path: string, query: Row | undefined, accept: string = V10): Promise<Row> {
  try {
    const res = await ctx.request({ method: "GET", path, query, headers: { accept } });
    return (res?.data ?? {}) as Row;
  } catch (e: any) {
    rethrow(ctx, e);
  }
}

/**
 * Een GET naar bol die een bestand teruggeeft (bijv. een factuur als pdf). Vraagt Tailr Core om het
 * antwoord als base64 (`responseType: "base64"`, vanaf de core-release met tailr-core#495).
 * Een oudere core kent die optie niet en geeft dan kapotte tekst zonder `size`: dan een duidelijke fout.
 */
export async function getFile(ctx: any, path: string, accept: string): Promise<{ data: string; size: number; contentType: string }> {
  let res: any;
  try {
    res = await ctx.request({ method: "GET", path, headers: { accept }, responseType: "base64" });
  } catch (e: any) {
    rethrow(ctx, e);
  }
  if (typeof res?.size !== "number" || typeof res?.data !== "string") {
    ctx.fail("script_error", "This Tailr Core cannot fetch files yet (binary responses need a newer release). Ask the administrator to update Tailr Core.");
  }
  return { data: res.data, size: res.size, contentType: headerOf(res.headers, "content-type") ?? accept };
}

/**
 * Een schrijfverzoek (POST, PUT, PATCH) naar bol. Content-Type en Accept zijn het mediatype van de
 * versie; bol weigert een gewone application/json.
 */
export async function send(ctx: any, method: "POST" | "PUT" | "PATCH", path: string, body: Row, conflict: string, type: string = V11): Promise<Row> {
  try {
    const res = await ctx.request({ method, path, body, headers: { accept: type, "content-type": type } });
    return { status: Number(res?.status ?? 0), data: (res?.data && typeof res.data === "object" ? res.data : {}) as Row };
  } catch (e: any) {
    rethrow(ctx, e, conflict);
  }
}

/** Een getal of null. */
export function num(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Bedrag afronden op centen, zonder -0. */
export function cents(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

/**
 * Datum uit een tijdstempel van bol (seconden of milliseconden sinds 1970). bol zet een dag op
 * middernacht Nederlandse tijd (22:00 of 23:00 UTC de dag ervoor); met twaalf uur erbij valt de
 * datum in UTC op de juiste dag, zonder tijdzonetabel (die heeft de zandbak niet).
 * Tekst (al een datum) komt terug zoals hij is, ingekort tot JJJJ-MM-DD als dat kan.
 */
export function dayOf(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "string" && !/^\d+$/.test(v)) return DATE.test(v.slice(0, 10)) ? v.slice(0, 10) : v;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const ms = n > 1e11 ? n : n * 1000;
  return new Date(ms + 12 * 3600 * 1000).toISOString().slice(0, 10);
}

/** De waarde van een UBL-veld: { value } of de waarde zelf. */
export function ubl(v: unknown): any {
  if (v && typeof v === "object" && !Array.isArray(v) && "value" in (v as Row)) return (v as Row).value;
  if (Array.isArray(v)) return v.length ? ubl(v[0]) : null;
  return v ?? null;
}
