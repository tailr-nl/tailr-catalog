import type { Row } from "./lib/orders";
import { isDate } from "./lib/planning";

const MAX_DAYS = 400;
const MAX_ROWS = 5000;
const AGENTS = ["chatgpt-user", "oai-searchbot", "gptbot", "claude-user", "claude-searchbot", "claudebot", "perplexity-user", "perplexitybot", "mistralai-user", "duckassistbot"];
const GROUPS: Row = { day_path: "dag_pad", path: "pad", day: "dag" };
const PATH = /^\/[^\s?#]{0,254}$/;

/**
 * Hoe vaak AI-bezoekers (ChatGPT, Claude, Perplexity en dergelijke) pagina's van de shop ophaalden, per dag, soort
 * bezoeker en pad (route `kph/ai-bezoek` van een plug-in van de shop). Alleen datum, soort, pad en aantal: geen
 * IP-adres en geen querystring. Eén GET.
 */
export default async function listAiVisits(args: Row, ctx: any) {
  if (!isDate(args.from) || !isDate(args.to)) ctx.fail("invalid_input", "from and to must be dates as YYYY-MM-DD");
  if (args.from > args.to) ctx.fail("invalid_input", "from must not be after to");
  const days = (Date.parse(`${args.to}T00:00:00Z`) - Date.parse(`${args.from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_DAYS) ctx.fail("invalid_input", `The period is at most ${MAX_DAYS} days`);
  const group = args.group ?? "day_path";
  if (typeof group !== "string" || !(group in GROUPS)) ctx.fail("invalid_input", "group must be day_path, path or day");
  const query: Row = { from: args.from, to: args.to, groep: GROUPS[group] };
  if (args.agent !== undefined && args.agent !== null) {
    if (typeof args.agent !== "string" || !AGENTS.includes(args.agent)) ctx.fail("invalid_input", `agent must be one of: ${AGENTS.join(", ")}`);
    query.soort = args.agent;
  }
  if (args.path !== undefined && args.path !== null && args.path !== "") {
    if (typeof args.path !== "string" || !PATH.test(args.path)) ctx.fail("invalid_input", 'path must be a path on the shop that starts with "/", without ? or #');
    query.pad = args.path;
  }

  let d: Row;
  try {
    d = (await ctx.request({ method: "GET", path: "/kph/ai-bezoek", query })).data ?? {};
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", "The shop does not have the plugin that provides wc/v3/kph/ai-bezoek");
    if (e?.status === 400) ctx.fail("invalid_input", `The shop refused: ${String(e?.message ?? "").slice(0, 300)}`);
    throw e;
  }
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  const count = (value: unknown): number | null => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null);
  const rows: Row[] = (Array.isArray(d!.rijen) ? d!.rijen : []).filter((r: unknown) => r && typeof r === "object").slice(0, MAX_ROWS);
  const perAgent: Row = {};
  if (d!.per_soort && typeof d!.per_soort === "object") {
    for (const [k, v] of Object.entries(d!.per_soort as Row)) {
      if (AGENTS.includes(k) && count(v) !== null) perAgent[k] = v;
    }
  }
  return {
    from: args.from,
    to: args.to,
    groep: group,
    rijen: rows.map((r) => {
      const out: Row = { soort: short(r.soort, 32), aantal: count(r.aantal) ?? 0 };
      if (group !== "path") out.dag = isDate(r.dag) ? r.dag : null;
      if (group !== "day") out.pad = short(r.pad, 255);
      if (group === "path") {
        out.dagen = count(r.dagen);
        out.laatst = isDate(r.laatst) ? r.laatst : null;
      }
      if (group === "day") out.paginas = count(r.paginas);
      return out;
    }),
    afgekapt: d!.afgekapt === true,
    totaal: count(d!.totaal) ?? 0,
    per_soort: perAgent,
    soorten: (Array.isArray(d!.soorten) ? d!.soorten : [])
      .filter((s: unknown) => s && typeof s === "object" && AGENTS.includes((s as Row).soort))
      .map((s: Row) => ({ soort: s.soort, herkend_aan: short(s.herkend_aan, 40), dienst: short(s.dienst, 40), doel: short(s.doel, 20) })),
    geteld_sinds: isDate(d!.sinds) ? d!.sinds : null,
  };
}
