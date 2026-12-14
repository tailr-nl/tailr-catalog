import type { Row } from "./lib/orders";
import { isDate } from "./lib/planning";

const MAX_DAYS = 366;
const MAX_ROWS = 5000;

/**
 * Herkomst van bestellingen over een periode (route `kph/herkomst` van een plug-in van de shop): per bestelling
 * hoe de klant op de site kwam, zoals WooCommerce dat bij het afrekenen bewaart (soort, bron, medium), waar de
 * bestelling is aangemaakt, status en totaal. Geen gegevens van de klant.
 */
export default async function listOrderSources(args: Row, ctx: any) {
  if (!isDate(args.from) || !isDate(args.to)) ctx.fail("invalid_input", "from and to must be dates as YYYY-MM-DD");
  if (args.from > args.to) ctx.fail("invalid_input", "from must not be after to");
  const days = (Date.parse(`${args.to}T00:00:00Z`) - Date.parse(`${args.from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_DAYS) ctx.fail("invalid_input", `The period is at most ${MAX_DAYS} days`);

  let d: Row;
  try {
    d = (await ctx.request({ method: "GET", path: "/kph/herkomst", query: { from: args.from, to: args.to } })).data ?? {};
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", "The shop does not have the plugin that provides wc/v3/kph/herkomst");
    if (e?.status === 400) ctx.fail("invalid_input", `The shop refused: ${String(e?.message ?? "").slice(0, 300)}`);
    throw e;
  }
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const all: Row[] = (Array.isArray(d.bestellingen) ? d.bestellingen : []).filter((r: unknown) => r && typeof r === "object");
  return {
    from: args.from,
    to: args.to,
    bestellingen: all.slice(0, MAX_ROWS).map((r) => ({
      order_id: num(r.order_id),
      datum: short(r.datum, 10),
      status: short(r.status, 40),
      totaal: num(r.totaal),
      via: short(r.via, 40),
      type: short(r.type, 40),
      bron: short(r.bron, 100),
      medium: short(r.medium, 100),
      campagne: short(r.campagne, 100),
    })),
    ...(all.length > MAX_ROWS ? { afgekapt: true } : {}),
  };
}
