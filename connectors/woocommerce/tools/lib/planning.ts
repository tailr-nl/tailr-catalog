import type { Row } from "./orders";

/**
 * Gedeeld door get_dispatch_plan en set_dispatch_date. Beide spreken de route `kph/planning` aan (onder wc/v3,
 * zodat de WooCommerce-sleutel geldt). Die route komt uit een plug-in van de shop, bovenop een verzendplanning;
 * zie de README voor wat hij teruggeeft.
 */

const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Het antwoord van de route, beperkt tot bekende velden. */
export function shapePlan(d: Row): Row {
  const units: Row[] = (Array.isArray(d.units) ? d.units : []).filter((u: unknown) => u && typeof u === "object").slice(0, 500);
  return {
    order_id: Number(d.order_id) || null,
    status: short(d.status, 40),
    eligible: d.eligible === true,
    revision: short(d.revision, 128),
    units: units.map((u) => ({
      key: short(u.key, 40),
      item: Number(u.item) || null,
      unit: Number.isInteger(u.unit) ? u.unit : null,
      name: short(u.name, 300),
      maker: short(u.maker, 100),
      date: isDate(u.date) ? u.date : null,
      slot: Number.isInteger(u.slot) ? u.slot : null,
      mismatch: u.mismatch === true,
    })),
  };
}

/** Een fout van de route vertalen. 404 kan ook betekenen dat de plug-in ontbreekt. */
export function failPlan(ctx: any, e: any, orderId: number): never {
  if (e?.status === 404) ctx.fail("not_found", `No order with id ${orderId}, or the shop does not have the plugin that provides wc/v3/kph/planning`);
  if (e?.status === 501) ctx.fail("not_found", "The shop's shipping planner is not active");
  if (e?.status === 400) ctx.fail("invalid_input", `The shop refused: ${String(e?.message ?? "").slice(0, 300)}`);
  throw e;
}
