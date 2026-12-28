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
  const body = await send(ctx, { method: "POST", path, body: [task] });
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
  if (status === "failed") head.error = errorOf(code, t?.status_message ?? body.status_message);
  return { head, result: status === "failed" ? [] : resultOf(t) };
}

/** Eén verzoek, nooit herhaald. Alleen HTTP 402 krijgt een eigen melding. */
async function send(ctx: any, req: Row): Promise<any> {
  try {
    return (await ctx.request(req)).data ?? {};
  } catch (e: any) {
    // HTTP 402 komt zonder tekst van de bron door; zonder deze melding lijkt het een fout in de invoer.
    if (e?.status === 402) ctx.fail("invalid_input", "DataForSEO: 402 Payment Required. The balance of the DataForSEO account is too low or billing failed; nothing was delivered.");
    throw e;
  }
}

function errorOf(code: number, message: unknown): Row {
  return { code, message: String(message ?? "No usable answer").slice(0, 200) };
}

function resultOf(task: any): Row[] {
  return Array.isArray(task?.result) ? task.result.filter((r: any) => r && typeof r === "object") : [];
}

// ---- Standard-methode: taken plaatsen en later ophalen ----

/**
 * Plaatst taken in één betaald verzoek. Geeft per ingevoerde taak, in dezelfde volgorde, created of failed.
 * Met een keyword in de taak wordt het antwoord daarop gekoppeld, anders op volgorde.
 */
export async function postTasks(ctx: any, path: string, tasks: Row[]): Promise<Row> {
  const body = await send(ctx, { method: "POST", path, body: tasks });
  const answers: any[] = Array.isArray(body.tasks) ? body.tasks : [];
  const byKeyword = new Map<string, any[]>();
  for (const a of answers) {
    const k = a?.data?.keyword;
    if (typeof k !== "string") continue;
    if (!byKeyword.has(k)) byKeyword.set(k, []);
    byKeyword.get(k)!.push(a);
  }
  const sent = new Set(tasks.map((t) => t.keyword));
  const items = tasks.map((task, i) => {
    // Op volgorde alleen als dat antwoord niet bij een ander ingevoerd woord hoort: een aangemaakte taak mag niet zoekraken.
    const echo = answers[i]?.data?.keyword;
    const byOrder = task.keyword !== undefined && echo !== undefined && sent.has(echo) ? undefined : answers[i];
    const a = byKeyword.get(task.keyword)?.shift() ?? byOrder;
    const code = Number(a?.status_code ?? body.status_code ?? 0);
    const created = code === 20100 && typeof a?.id === "string";
    return {
      ...(task.keyword === undefined ? {} : { keyword: task.keyword }),
      status: created ? "created" : "failed",
      task_id: created ? a.id : null,
      cost_usd: num(a?.cost),
      ...(created ? {} : { error: errorOf(code, a?.status_message ?? body.status_message) }),
    };
  });
  // Het totaal van de bron; anders de som, maar alleen als elk bedrag bekend is.
  const sum = items.every((i) => i.cost_usd !== null) ? Math.round(items.reduce((s, i) => s + (i.cost_usd as number), 0) * 1e6) / 1e6 : null;
  return { source: "DataForSEO", environment: environment(ctx), fetched_at: new Date(ctx.now).toISOString(), cost_usd: num(body.cost) ?? sum, items };
}

// Het id gaat het pad in: alleen de UUID-vorm van een DataForSEO-id.
const TASK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Haalt één geplaatste taak op (gratis; cost_usd is altijd 0, betaald is bij het plaatsen).
 * data zijn de instellingen waarmee de taak is geplaatst, zoals DataForSEO die teruggeeft.
 */
export async function getTask(ctx: any, path: string, taskId: unknown): Promise<{ head: Row; data: Row; result: Row[] }> {
  if (typeof taskId !== "string" || !TASK_ID.test(taskId)) ctx.fail("invalid_input", "task_id must be a DataForSEO task id, as returned when the task was created");
  const body = await send(ctx, { method: "GET", path: `${path}/${taskId}` });
  const t = Array.isArray(body.tasks) ? body.tasks[0] : undefined;
  const code = Number(t?.status_code ?? body.status_code ?? 0);
  const status = code === 40601 || code === 40602 ? "pending" : code === 20000 ? "ok" : code === 40106 ? "partial" : code === 40102 ? "no_results" : "failed";
  const head: Row = { status, source: "DataForSEO", environment: environment(ctx), fetched_at: new Date(ctx.now).toISOString(), task_id: taskId, cost_usd: 0 };
  if (status === "failed") head.error = errorOf(code, t?.status_message ?? body.status_message);
  return { head, data: t?.data ?? {}, result: status === "ok" || status === "partial" || status === "no_results" ? resultOf(t) : [] };
}

// ---- Gedeeld door Live en Standard ----

export function deviceOf(ctx: any, value: unknown): "desktop" | "mobile" {
  const device = value ?? "desktop";
  if (device !== "desktop" && device !== "mobile") ctx.fail("invalid_input", "device must be desktop or mobile");
  return device as "desktop" | "mobile";
}

/** 1 tot 1000 zoekwoorden voor zoekvolume, genormaliseerd en zonder dubbele. */
export function volumeKeywords(ctx: any, value: unknown): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 1000) ctx.fail("invalid_input", "keywords must be a list of 1 to 1000 keywords");
  return [...new Set((value as unknown[]).map((k) => keywordOf(ctx, k, "keywords")))];
}

/** date_from voor history_months (1 tot 47, standaard 12). */
export function historyFrom(ctx: any, value: unknown): string {
  const back = intIn(ctx, value, "history_months", 1, 47, 12);
  const now = new Date(ctx.now);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 10);
}

/** Eén item per gevraagd zoekwoord, in de gevraagde volgorde. */
export function volumeItems(keywords: string[], result: Row[]): Row[] {
  const found = new Map(result.map((r) => [normal(r.keyword), r]));
  return keywords.map((keyword) => {
    const r = found.get(keyword);
    const bid = { low: num(r?.low_top_of_page_bid), high: num(r?.high_top_of_page_bid) };
    return {
      keyword,
      // null = de bron geeft geen cijfer; dat is iets anders dan 0 zoekopdrachten.
      volume: num(r?.search_volume),
      months: months(r?.monthly_searches),
      competition: r?.competition ?? null,
      competition_index: num(r?.competition_index),
      cpc_usd: num(r?.cpc),
      bid_usd: bid.low === null && bid.high === null ? null : bid,
      ...(r?.spell ? { data_is_for: String(r.spell) } : {}),
    };
  });
}

/**
 * Een omleiding van Google (https://google.com/goto?url=…), zoals Google die sinds eind augustus 2026
 * in de resultaten zet. Zonder resolve_goto_urls geeft DataForSEO die door met domain "google.com".
 * De zandbak (QuickJS) kent geen URL: het adres lezen we zelf.
 */
function isGoogleGoto(url: unknown): boolean {
  if (typeof url !== "string") return false;
  const m = /^https?:\/\/([^\/?#]+)(\/[^?#]*)?/i.exec(url.trim());
  if (!m) return false;
  const host = m[1].replace(/:\d+$/, "").toLowerCase();
  const path = (m[2] ?? "/").replace(/\/+$/, "");
  return (host === "google.com" || host === "www.google.com") && path === "/goto";
}

/**
 * Eén gewoon resultaat. Een onopgeloste omleiding krijgt domain null; de url blijft het goto-adres.
 * from_web: DataForSEO heeft een vervuild resultaat vervangen of aangevuld (resolve_poisoned_results).
 */
function serpItem(i: any): Row {
  const url = i.url ?? null;
  const restored = Array.isArray(i.checks) && i.checks.includes("from_web") ? { from_web: true } : {};
  if (isGoogleGoto(url)) return { position: num(i.rank_group), domain: null, url, title: i.title ?? null, unresolved_redirect: true, ...restored };
  return { position: num(i.rank_group), domain: i.domain ?? null, url, title: i.title ?? null, ...restored };
}

/** Het deel van het antwoord na de kop: alleen gewone resultaten, hooguit depth. */
export function serpAnswer(query: { keyword: unknown; location_code: unknown; language_code: unknown; device: unknown }, depth: number, result: Row[]): Row {
  const r: any = result[0] ?? {};
  const organic = (Array.isArray(r.items) ? r.items : [])
    .filter((i: any) => i?.type === "organic")
    .slice(0, depth);
  const items = organic.map(serpItem);
  // Zonder checks-veld is niet te zien of er iets is hersteld: dan null (onbekend), geen 0.
  const restored = organic.some((i: any) => "checks" in i) ? items.filter((i: Row) => i.from_web).length : null;
  return { data_source: "Google", ...query, measured_at: r.datetime ?? null, ...(r.spell?.keyword ? { data_is_for: String(r.spell.keyword) } : {}), restored, count: items.length, items };
}
