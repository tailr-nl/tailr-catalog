import type { Row } from "./lib/orders";

const STATUSES = ["publish", "trash", "any"];

/**
 * Maatwerkaanvragen die klanten via de site insturen (route `kph/maatwerk` van een plug-in van de shop),
 * nieuwste eerst. Zonder naam, e-mail, telefoon of adres: de route geeft die niet, en deze functie neemt
 * alleen de bekende velden over. De vrije tekst (wensen) kan toch iets persoonlijks bevatten; de route
 * vervangt e-mailadressen, telefoonnummers en postcodes. Daarom alleen voor apps; de AI gebruikt
 * list_custom_requests_overview, zonder wensen.
 */
export default async function listCustomRequests(args: Row, ctx: any) {
  const page = args.page ?? 1;
  const perPage = args.per_page ?? 20;
  const status = args.status ?? "publish";
  if (!Number.isInteger(page) || page < 1 || page > 1000) ctx.fail("invalid_input", "page must be a whole number from 1 to 1000");
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) ctx.fail("invalid_input", "per_page must be a whole number from 1 to 100");
  if (typeof status !== "string" || !STATUSES.includes(status)) ctx.fail("invalid_input", `status must be one of: ${STATUSES.join(", ")}`);

  let d: Row;
  try {
    d = (await ctx.request({ method: "GET", path: "/kph/maatwerk", query: { page, per_page: perPage, status } })).data ?? {};
  } catch (e: any) {
    if (e?.status === 404) ctx.fail("not_found", "The shop does not have the plugin that provides wc/v3/kph/maatwerk");
    throw e;
  }
  const short = (value: unknown, limit: number): string | null => (typeof value === "string" && value !== "" ? value.slice(0, limit) : null);
  const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const rows: Row[] = (Array.isArray(d.aanvragen) ? d.aanvragen : []).filter((r: unknown) => r && typeof r === "object");
  const total = num(d.totaal) ?? rows.length;
  return {
    aanvragen: rows.slice(0, perPage).map((r) => ({
      id: num(r.id),
      datum: short(r.datum, 40),
      status: short(r.status, 20),
      model: short(r.basis, 200),
      plaatsing: short(r.plaatsing, 100),
      levering: short(r.levering, 100),
      lengte_cm: num(r.afmetingen?.lengte),
      breedte_cm: num(r.afmetingen?.breedte),
      hoogte_cm: num(r.afmetingen?.hoogte),
      katten: num(r.katten),
      gewicht_kg: num(r.gewicht_kg),
      wensen: short(r.wensen, 2000),
      bestanden: num(r.bestanden) ?? 0,
      mail_verstuurd: typeof r.mail_verstuurd === "boolean" ? r.mail_verstuurd : null,
      beheer_url: short(r.beheer_url, 500),
      herkomst: r.herkomst && typeof r.herkomst === "object"
        ? { type: short(r.herkomst.type, 40), bron: short(r.herkomst.bron, 100), medium: short(r.herkomst.medium, 100) }
        : null,
    })),
    totaal: total,
    pagina: page,
    meer: page < (num(d.paginas) ?? 0),
    ...(typeof d.toelichting === "string" ? { toelichting: d.toelichting.slice(0, 300) } : {}),
  };
}
