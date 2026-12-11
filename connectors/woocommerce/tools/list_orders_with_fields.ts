import { MAX_LINES, describeFields, hasFields, readFields, settings, type Row } from "./lib/orders";

/**
 * Bestellingen met de eigen velden van de shop erbij, in één aanroep per pagina. Voor een planning
 * of rapport dat anders per bestelling get_order_fields en get_order zou moeten aanroepen.
 * Geen gegevens van de klant: alleen nummer, status, datums, bedragen, land, verzendmethode, regels en eigen velden.
 */
export default async function listOrdersWithFields(args: Row, ctx: any) {
  const cfg = settings(ctx);
  const text = (value: unknown, name: string, limit: number): string | undefined => {
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value !== "string" || value.length > limit || /[\u0000-\u001f]/.test(value)) ctx.fail("invalid_input", `${name} must be text of at most ${limit} characters`);
    return value as string;
  };
  const whole = (value: unknown, name: string, fallback: number, max: number): number => {
    if (value === undefined || value === null || value === "") return fallback;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > max) ctx.fail("invalid_input", `${name} must be a whole number from 1 to ${max}`);
    return n;
  };
  const perPage = whole(args.per_page, "per_page", 20, 100);
  const page = whole(args.page, "page", 1, 10_000);
  const query: Row = { per_page: perPage, page, orderby: "date", order: "desc" };
  const status = text(args.status, "status", 200);
  const after = text(args.after, "after", 40);
  const before = text(args.before, "before", 40);
  const search = text(args.search, "search", 100);
  if (status) query.status = status;
  if (after) query.after = after;
  if (before) query.before = before;
  if (search) query.search = search;

  const rows = (await ctx.request({ method: "GET", path: "/orders", query })).data;
  const orders: Row[] = Array.isArray(rows) ? rows : [];
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  return {
    bestellingen: orders.map((o: Row) => ({
      id: o.id,
      nummer: short(String(o.number ?? o.id), 40),
      status: short(o.status, 40),
      datum: short(o.date_created, 40),
      betaald: short(o.date_paid, 40),
      afgerond: short(o.date_completed, 40),
      totaal: short(o.total, 40),
      btw: short(o.total_tax, 40),
      valuta: short(o.currency, 10),
      betaalmethode: short(o.payment_method_title, 100),
      herkomst: short(o.created_via, 60),
      land: short(o.billing?.country, 10),
      velden: readFields(o.meta_data, cfg.order),
      verzending: (Array.isArray(o.shipping_lines) ? o.shipping_lines : []).slice(0, 10).map((v: Row) => ({ methode: short(v.method_id, 60), titel: short(v.method_title, 100) })),
      regels: (Array.isArray(o.line_items) ? o.line_items : []).slice(0, MAX_LINES).map((l: Row) => ({
        regel_id: l.id,
        product_id: l.product_id,
        naam: short(l.name, 200),
        aantal: l.quantity,
        totaal: short(l.total, 40),
        btw: short(l.total_tax, 40),
        afbeelding: short(l.image?.src, 500),
        velden: readFields(l.meta_data, cfg.line),
      })),
    })),
    pagina: page,
    per_pagina: perPage,
    meer: orders.length === perPage,
    beschikbare_velden: describeFields(cfg),
    ...(hasFields(cfg) ? {} : { toelichting: "No extra fields are configured for this connection. An administrator can add them in the setting EXTRA_FIELDS." }),
  };
}
