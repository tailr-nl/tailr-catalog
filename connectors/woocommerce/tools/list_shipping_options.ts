/**
 * Verzendzones van de shop met per zone de ingeschakelde verzendmethoden en hun kosten.
 *
 * WooCommerce heeft hier twee lijsten voor: de zones, en per zone de methoden. De kosten staan in
 * de instellingen van de methode en kunnen een formule zijn (bijv. "10 + 2 * [qty]"); die gaat als
 * tekst mee. Kosten zijn exclusief btw, zoals WooCommerce ze bewaart.
 */
const MAX_ZONES = 25;

type Row = Record<string, any>;
const text = (value: unknown, limit = 200): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
const setting = (method: Row, key: string): string | null => text(method?.settings?.[key]?.value, 100);

export default async function listShippingOptions(_args: Row, ctx: any) {
  const zones = (await ctx.request({ method: "GET", path: "/shipping/zones" })).data;
  if (!Array.isArray(zones)) ctx.fail("source_error", "WooCommerce returned an unexpected list of shipping zones");

  const out: Row[] = [];
  for (const zone of (zones as Row[]).slice(0, MAX_ZONES)) {
    if (!Number.isInteger(zone?.id) || zone.id < 0) continue;
    const methods = (await ctx.request({ method: "GET", path: `/shipping/zones/${zone.id}/methods` })).data;
    out.push({
      zone_id: zone.id,
      zone: text(zone.name),
      methoden: (Array.isArray(methods) ? methods : [])
        .filter((m: Row) => m?.enabled === true)
        .map((m: Row) => ({
          method_id: text(m.method_id, 60),
          titel: text(m.title, 100) ?? text(m.method_title, 100),
          kosten_excl_btw: setting(m, "cost"),
          gratis_vanaf: setting(m, "min_amount"),
        })),
    });
  }
  return { zones: out, complete: (zones as Row[]).length <= MAX_ZONES };
}
