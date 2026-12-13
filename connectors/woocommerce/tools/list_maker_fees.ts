import type { Row } from "./lib/orders";
import { isDate } from "./lib/planning";

const MAX_DAYS = 366;
const MAX_ROWS = 5000;

/**
 * Makersvergoeding per bestelregel over een periode (route `kph/vergoeding` van een plug-in van de shop), met
 * dezelfde rekenregels als het rapport van de shop: bestellingen die in de periode zijn afgerond, netto stuks na
 * retouren, vergoeding per stuk en totaal. Geen gegevens van de klant.
 */
export default async function listMakerFees(args: Row, ctx: any) {
  if (!isDate(args.from) || !isDate(args.to)) ctx.fail("invalid_input", "from and to must be dates as YYYY-MM-DD");
  if (args.from > args.to) ctx.fail("invalid_input", "from must not be after to");
  const days = (Date.parse(`${args.to}T00:00:00Z`) - Date.parse(`${args.from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_DAYS) ctx.fail("invalid_input", `The period is at most ${MAX_DAYS} days`);
  const maker = args.maker ?? "";
  if (typeof maker !== "string" || maker.length > 100) ctx.fail("invalid_input", "maker must be a maker's name (at most 100 characters), or left out for all makers");

  let d: Row;
  try {
    d = (await ctx.request({ method: "GET", path: "/kph/vergoeding", query: { from: args.from, to: args.to, ...(maker ? { maker } : {}) } })).data ?? {};
  } catch (e: any) {
    if (e?.status === 404 || e?.status === 501) ctx.fail("not_found", "The shop does not have the plugin that provides wc/v3/kph/vergoeding, or its maker fees are not active");
    if (e?.status === 400) ctx.fail("invalid_input", `The shop refused: ${String(e?.message ?? "").slice(0, 300)}`);
    throw e;
  }
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const all: Row[] = (Array.isArray(d.rijen) ? d.rijen : []).filter((r: unknown) => r && typeof r === "object");
  const rows = all.slice(0, MAX_ROWS).map((r) => ({
    order_id: num(r.order_id),
    afgerond: short(r.afgerond, 10),
    besteld: short(r.besteld, 10),
    maker: short(r.maker, 100),
    product: short(r.product, 300),
    aantal: num(r.aantal),
    prijs: num(r.prijs),
    vergoeding: num(r.vergoeding),
    vergoeding_totaal: num(r.vergoeding_totaal),
  }));
  return {
    from: args.from,
    to: args.to,
    maker: maker || null,
    rijen: rows,
    totaal: num(d.totaal) ?? Math.round(rows.reduce((s, r) => s + (r.vergoeding_totaal ?? 0), 0) * 100) / 100,
    ...(all.length > MAX_ROWS ? { afgekapt: true } : {}),
  };
}
