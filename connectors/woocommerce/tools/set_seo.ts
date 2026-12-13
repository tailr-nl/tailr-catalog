import { DESCRIPTION_MAX, TITLE_MAX, fail, shape, target, text } from "./lib/seo";
import type { Row } from "./lib/orders";

/**
 * Zet de eigen titel en/of omschrijving voor Google van één pagina, bericht, product of categorie.
 * Alleen wat je meegeeft verandert; "" haalt de eigen waarde weg (dan geldt weer de oude waarde uit
 * Rank Math of het sjabloon). Eén POST; het antwoord geeft wat de site nu toont en wat hij eerst toonde.
 */
export default async function setSeo(args: Row, ctx: any) {
  const where = target(ctx, args);
  const title = text(ctx, args.title, "title", TITLE_MAX);
  const description = text(ctx, args.description, "description", DESCRIPTION_MAX);
  if (title === undefined && description === undefined) ctx.fail("invalid_input", 'Give title and/or description ("" removes the own value)');
  const body: Row = { ...where };
  if (title !== undefined) body.title = title;
  if (description !== undefined) body.description = description;
  try {
    return shape((await ctx.request({ method: "POST", path: "/kph/seo", body })).data ?? {});
  } catch (e: any) {
    fail(ctx, e, where);
  }
}
