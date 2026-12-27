/**
 * Gedeelde hulpfuncties voor de DataForSEO-connector (API v3).
 *
 * Elk antwoord heeft een algemene status en per taak een eigen status en kosten. Een mislukte taak
 * gaat niet als uitzondering terug maar als status "failed", mét cost_usd: zo weet de aanroeper
 * altijd wat een poging heeft gekost. Fouten in de invoer stoppen vóór er iets wordt verstuurd.
 */

export type Row = Record<string, any>;

export const MAX_WORDS = 10;
export const MAX_CHARS = 80;
// Een zoekoperator maakt een SERP-opvraging vijf keer zo duur; het zijn ook geen gewone zoekwoorden.
// Ook na een aanhalingsteken, haakje of minteken, maar niet als staart van een gewoon woord (android:, website:).
const OPERATOR = /(?<![\p{L}\p{N}_])(allinanchor|allintext|allintitle|allinurl|cache|define|definition|filetype|id|inanchor|info|intext|intitle|inurl|link|site)[:：]/iu;

/** Zoekwoord zoals DataForSEO het teruggeeft: kleine letters, enkele spaties. */
export function normal(value: unknown): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function keywordOf(ctx: any, value: unknown, name = "keyword"): string {
  if (typeof value !== "string") ctx.fail("invalid_input", `${name} must be text`);
  const s = normal(value);
  if (!s) ctx.fail("invalid_input", `${name} is required`);
  if (s.length > MAX_CHARS || s.split(" ").length > MAX_WORDS) ctx.fail("invalid_input", `${name} can be at most ${MAX_CHARS} characters and ${MAX_WORDS} words`);
  if (/[%+]/.test(s) || OPERATOR.test(s)) ctx.fail("invalid_input", `${name} must not contain %, + or a search operator such as site:`);
  return s;
}

export function intIn(ctx: any, value: unknown, name: string, min: number, max: number, dflt?: number): number {
  if (value === undefined || value === null || value === "") {
    if (dflt === undefined) ctx.fail("invalid_input", `${name} is required`);
    return dflt as number;
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) ctx.fail("invalid_input", `${name} must be a whole number from ${min} to ${max}`);
  return n;
}

export function marketOf(ctx: any, args: Row): { location_code: number; language_code: string } {
  const location_code = intIn(ctx, args.location_code, "location_code", 1000, 99999999);
  const language_code = String(args.language_code ?? "").trim();
  if (!/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(language_code)) ctx.fail("invalid_input", "language_code is required, e.g. nl, fr or en");
  return { location_code, language_code };
}

export function domainOf(ctx: any, value: unknown, name: string): string {
  const s = String(value ?? "").trim().toLowerCase().replace(/^www\./, "");
  if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(s)) ctx.fail("invalid_input", `${name} must be a domain without https://, e.g. example.com`);
  return s;
}

export function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Maandcijfers compact: oudste maand eerst, null als de bron die maand niet geeft. */
export function months(list: unknown): { from: string; volumes: (number | null)[] } | null {
  const by = new Map<number, number | null>();
  for (const m of Array.isArray(list) ? list : []) {
    if (Number.isInteger(m?.year) && m?.month >= 1 && m?.month <= 12) by.set(m.year * 12 + m.month - 1, num(m.search_volume));
  }
  if (!by.size) return null;
  const keys = [...by.keys()].sort((a, b) => a - b);
  const volumes: (number | null)[] = [];
  for (let k = keys[0]; k <= keys[keys.length - 1]; k++) volumes.push(by.get(k) ?? null);
  return { from: `${Math.floor(keys[0] / 12)}-${String((keys[0] % 12) + 1).padStart(2, "0")}`, volumes };
}

export function environment(ctx: any): string {
  return ctx.vars?.ENVIRONMENT === "sandbox" ? "sandbox" : "live";
}

/**
 * Eén betaalde taak. Geeft status ok, partial (40106), no_results (40102) of failed, met de kosten.
 * cost_usd is null als de bron geen bedrag noemt: dan zijn de kosten onbekend, niet nul.
 */
export async function runTask(ctx: any, path: string, task: Row): Promise<{ head: Row; result: Row[] }> {
  let body: any;
  try {
    body = (await ctx.request({ method: "POST", path, body: [task] })).data ?? {};
  } catch (e: any) {
    // HTTP 402 komt zonder tekst van de bron door; zonder deze melding lijkt het een fout in de invoer.
    if (e?.status === 402) ctx.fail("invalid_input", "DataForSEO: 402 Payment Required. The balance of the DataForSEO account is too low or billing failed; nothing was delivered.");
    throw e;
  }
  const t = Array.isArray(body.tasks) ? body.tasks[0] : undefined;
  const code = Number(t?.status_code ?? body.status_code ?? 0);
  const status = code === 20000 ? "ok" : code === 40106 ? "partial" : code === 40102 ? "no_results" : "failed";
  const head: Row = {
    status,
    source: "DataForSEO",
    environment: environment(ctx),
    fetched_at: new Date(ctx.now).toISOString(),
    task_id: t?.id ?? null,
    cost_usd: num(t?.cost) ?? num(body.cost),
  };
  if (status === "failed") head.error = { code, message: String(t?.status_message ?? body.status_message ?? "No usable answer").slice(0, 200) };
  const result = status === "failed" || !Array.isArray(t?.result) ? [] : t.result.filter((r: any) => r && typeof r === "object");
  return { head, result };
}
