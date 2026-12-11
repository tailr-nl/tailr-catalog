import { posInt, type Row } from "./lib/orders";

const MAX_NOTES = 50;
const TYPES = ["any", "customer", "internal"];

/**
 * De notities bij één bestelling, nieuwste eerst: wat WooCommerce en plugins noteren (statuswijzigingen,
 * betalingen, vaak het zendingnummer) en wat medewerkers erbij zetten. Eén antwoord per bestelling, met
 * hooguit 50 notities. Zonder de naam van wie de notitie schreef; de tekst is vrije tekst en is in
 * connector.json gemarkeerd als persoonsgegeven. Elke notitie draagt het id van de bestelling: dat is
 * het onderwerp voor de schuilnaam, zodat alle notities van één bestelling als één persoon tellen.
 */
export default async function listOrderNotes(args: Row, ctx: any) {
  const orderId = posInt(ctx, args.order_id, "order_id");
  const type = args.type === undefined || args.type === null || args.type === "" ? "any" : args.type;
  if (typeof type !== "string" || !TYPES.includes(type)) ctx.fail("invalid_input", `type must be one of: ${TYPES.join(", ")}`);
  let rows: unknown;
  try {
    rows = (await ctx.request({ method: "GET", path: `/orders/${orderId}/notes`, query: { type } })).data;
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", `No order with id ${orderId}`);
    throw e;
  }
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  const all: Row[] = (Array.isArray(rows) ? rows : []).filter((n) => n && typeof n === "object");
  all.sort((a, b) => String(b.date_created ?? "").localeCompare(String(a.date_created ?? "")));
  return {
    aantal: all.length,
    notities: all.slice(0, MAX_NOTES).map((n: Row) => ({
      bestelling: orderId,
      notitie_id: n.id,
      datum: short(n.date_created, 40),
      voor_klant: n.customer_note === true,
      tekst: short(n.note, 2000),
    })),
    meer: all.length > MAX_NOTES,
  };
}
