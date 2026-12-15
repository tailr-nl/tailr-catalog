/**
 * Gedeelde hulpfuncties voor de Pinterest-connector (API v5).
 *
 * Pinterest geeft fouten als { code, message }. ctx.request gooit bij een fout een uitzondering
 * met code (standaardfout van Tailr Core) en status (HTTP); we geven die door met een duidelijke
 * melding voor de AI.
 */

export type Row = Record<string, any>;

const ID = /^[0-9]{1,30}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Een id van Pinterest (bord of pin): alleen cijfers. */
export function idOf(ctx: any, value: unknown, name: string): string {
  const s = String(value ?? "").trim();
  if (!ID.test(s)) ctx.fail("invalid_input", `${name} must be a Pinterest id (digits only)`);
  return s;
}

/** Een geheel getal binnen grenzen, of de standaard. */
export function intIn(ctx: any, value: unknown, name: string, min: number, max: number, dflt: number): number {
  if (value === undefined || value === null || value === "") return dflt;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) ctx.fail("invalid_input", `${name} must be a whole number from ${min} to ${max}`);
  return n;
}

/** Tekst met een maximale lengte; undefined als niets is gegeven. */
export function textMax(ctx: any, value: unknown, name: string, max: number, required = false): string | undefined {
  if (value === undefined || value === null || String(value).trim() === "") {
    if (required) ctx.fail("invalid_input", `${name} is required`);
    return undefined;
  }
  if (typeof value !== "string") ctx.fail("invalid_input", `${name} must be text`);
  const s = (value as string).trim();
  if (s.length > max) ctx.fail("invalid_input", `${name} is ${s.length} characters; Pinterest allows at most ${max}`);
  return s;
}

/**
 * Een https-adres. Met ALLOWED_DOMAINS (komma's) moet de host een van die domeinen zijn
 * of een subdomein ervan: zo komen afbeelding en link alleen uit de eigen winkel.
 */
// De zandbak (QuickJS) kent geen URL: het adres lezen we zelf. Alleen https, geen inloggegevens, een gewone hostnaam.
export function httpsUrl(ctx: any, value: unknown, name: string, max: number): string {
  const s = (textMax(ctx, value, name, max, true) as string).trim();
  const m = /^https:\/\/([^\/?#\s]+)([\/?#]\S*)?$/i.exec(s);
  const authority = m?.[1] ?? "";
  if (!m || authority.includes("@")) ctx.fail("invalid_input", `${name} must be a full https address without login details`);
  const host = authority.replace(/:\d{1,5}$/, "").toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) ctx.fail("invalid_input", `${name} must be a full https address with a valid host name`);
  const allowed = String(ctx.vars?.ALLOWED_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^\.+/, ""))
    .filter(Boolean);
  if (allowed.length && !allowed.some((d) => host === d || host.endsWith("." + d))) {
    ctx.fail("invalid_input", `${name} must be on ${allowed.join(" or ")} (setting Allowed domains); got ${host}`);
  }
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

/** Vandaag in UTC (Pinterest rekent analytics in UTC). */
export function todayUtc(ctx: any): string {
  const now = typeof ctx.now === "number" ? ctx.now : Date.now();
  return new Date(now).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
}

/** Het beste afbeeldingsadres uit media van een pin (origineel, anders de grootste die er is). */
export function imageOf(media: Row | undefined): string | null {
  const images = media?.images;
  if (!images || typeof images !== "object") return null;
  for (const key of ["originals", "1200x", "600x", "400x300", "150x150"]) {
    if (images[key]?.url) return images[key].url;
  }
  const first = Object.values(images).find((v: any) => v && typeof v === "object" && v.url) as Row | undefined;
  return first?.url ?? null;
}

/** Een pin zoals de connector hem teruggeeft: compact, zonder de hele media-boom. */
export function shapePin(p: Row): Row {
  return {
    id: p.id,
    url: p.id ? `https://www.pinterest.com/pin/${p.id}/` : null,
    created_at: p.created_at ?? null,
    title: p.title ?? null,
    description: p.description ?? null,
    link: p.link ?? null,
    alt_text: p.alt_text ?? null,
    board_id: p.board_id ?? null,
    board_section_id: p.board_section_id ?? null,
    media_type: p.media?.media_type ?? null,
    image_url: imageOf(p.media),
    creative_type: p.creative_type ?? null,
    ...(p.pin_metrics ? { pin_metrics: p.pin_metrics } : {}),
  };
}

/** Een fout van Pinterest doorgeven, met de melding van Pinterest erbij. */
/** De instelling Pinterest-API: "api" (standaard) of "api-sandbox" */
export function sandboxSetting(ctx: any): string {
  return String(ctx.vars?.PINTEREST_API ?? "api").trim() || "api";
}

export function rethrow(ctx: any, e: any, what: string): never {
  const status = Number(e?.status ?? 0);
  const msg = String(e?.data?.message ?? e?.message ?? "unknown error");
  if (status === 404) ctx.fail("not_found", `${what} not found on Pinterest (${msg})`);
  if (status === 400 || status === 422) ctx.fail("invalid_input", `Pinterest refused: ${msg}`);
  throw e;
}
