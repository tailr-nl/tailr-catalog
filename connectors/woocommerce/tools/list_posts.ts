import type { Row } from "./lib/orders";
import { failPost, line, postId, shapePost } from "./lib/posts";

const STATUSES = ["publish", "draft", "future", "pending", "private", "any"];

/**
 * Berichten van de blog van de shop (WordPress, ook de Kennisbank), nieuwste eerst, zonder inhoud: id, titel, slug,
 * status, datum, link, samenvatting, categorieën, uitgelichte afbeelding en of het bericht uit de werkplek komt.
 * Eén GET per pagina.
 */
export default async function listPosts(args: Row, ctx: any) {
  const page = args.page ?? 1;
  const perPage = args.per_page ?? 20;
  const status = args.status ?? "any";
  if (!Number.isInteger(page) || page < 1 || page > 1000) ctx.fail("invalid_input", "page must be a whole number from 1 to 1000");
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) ctx.fail("invalid_input", "per_page must be a whole number from 1 to 100");
  if (typeof status !== "string" || !STATUSES.includes(status)) ctx.fail("invalid_input", `status must be one of: ${STATUSES.join(", ")}`);
  const query: Row = { page, per_page: perPage, status };
  if (args.category !== undefined && args.category !== null) query.categorie = postId(ctx, args.category, "category");
  const search = line(ctx, args.search, "search", 200);
  if (search) query.zoek = search;
  if (args.source !== undefined && args.source !== null) {
    if (args.source !== "workplace") ctx.fail("invalid_input", "source can only be workplace");
    query.bron = "werkplek";
  }

  let d: Row;
  try {
    d = (await ctx.request({ method: "GET", path: "/kph/berichten", query })).data ?? {};
  } catch (e: any) {
    failPost(ctx, e, "The posts route was not found");
  }
  const rows: Row[] = (Array.isArray(d!.berichten) ? d!.berichten : []).filter((r: unknown) => r && typeof r === "object");
  const pages = typeof d!.paginas === "number" ? d!.paginas : 0;
  return {
    berichten: rows.slice(0, perPage).map(shapePost),
    totaal: typeof d!.totaal === "number" ? d!.totaal : rows.length,
    pagina: page,
    meer: page < pages,
  };
}
