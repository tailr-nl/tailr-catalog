import { DESCRIPTION_MAX, TITLE_MAX, fail, shape, target, text } from "./lib/seo";
import { faqList } from "./lib/posts";
import type { Row } from "./lib/orders";

/**
 * Zet de eigen titel en/of omschrijving voor Google van één pagina, bericht, product of categorie, en/of de eigen
 * FAQ (vragen met antwoord, als FAQPage-schema en desgewenst zichtbaar op de pagina; sinds 0.18.0).
 * Alleen wat je meegeeft verandert; "" haalt de eigen waarde weg (dan geldt weer de oude waarde uit
 * Rank Math of het sjabloon). Eén POST; het antwoord geeft wat de site nu toont en wat hij eerst toonde.
 */
export default async function setSeo(args: Row, ctx: any) {
  const where = target(ctx, args);
  const title = text(ctx, args.title, "title", TITLE_MAX);
  const description = text(ctx, args.description, "description", DESCRIPTION_MAX);
  const faq = faqList(ctx, args.faq);
  if (args.faq_visible !== undefined && args.faq_visible !== null && typeof args.faq_visible !== "boolean") ctx.fail("invalid_input", "faq_visible must be true or false");
  const faqVisible: boolean | undefined = typeof args.faq_visible === "boolean" ? args.faq_visible : undefined;
  if (title === undefined && description === undefined && faq === undefined && faqVisible === undefined) {
    ctx.fail("invalid_input", 'Give title, description, faq and/or faq_visible ("" removes the own value, [] removes the FAQ)');
  }
  const body: Row = { ...where };
  if (title !== undefined) body.title = title;
  if (description !== undefined) body.description = description;
  if (faq !== undefined) body.faq = faq;
  if (faqVisible !== undefined) body.faq_tonen = faqVisible;
  try {
    return shape((await ctx.request({ method: "POST", path: "/kph/seo", body })).data ?? {});
  } catch (e: any) {
    fail(ctx, e, where);
  }
}
