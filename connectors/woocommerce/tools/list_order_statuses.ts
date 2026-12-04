import { EDITABLE, settings, type Row } from "./lib/orders";

/**
 * De statussen die deze shop kent, ook eigen statussen van plugins, met het aantal bestellingen.
 * WooCommerce geeft ze in het rapport met totalen per status.
 */
export default async function listOrderStatuses(_args: Row, ctx: any) {
  const cfg = settings(ctx);
  const rows = (await ctx.request({ method: "GET", path: "/reports/orders/totals" })).data;
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  const statuses = (Array.isArray(rows) ? rows : []).slice(0, 100).map((r: Row) => ({ status: short(r?.slug, 40), naam: short(r?.name, 100), aantal: Number.isFinite(Number(r?.total)) ? Number(r.total) : null }));
  const known = new Set(statuses.map((s: Row) => s.status));
  const warnings = cfg.drafts.filter((d) => !known.has(d)).map((d) => `The draft status "${d}" from the setting DRAFT_STATUSES does not exist in this shop.`);
  return {
    statussen: statuses,
    concept_statussen: ["pending", ...cfg.drafts],
    aanpasbaar_met_update_order: [...EDITABLE, ...cfg.drafts],
    ...(warnings.length ? { waarschuwingen: warnings } : {}),
  };
}
