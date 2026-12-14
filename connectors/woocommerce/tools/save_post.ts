import type { Row } from "./lib/orders";
import {
  CONTENT_MAX, EXCERPT_MAX, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX, TITLE_MAX,
  block, failPost, faqList, futureDate, line, postId, shapeFullPost,
} from "./lib/posts";

/**
 * Maakt een bericht op de blog van de shop, of werkt een bestaand concept of ingepland bericht bij. Alleen als concept
 * (draft) of ingepland op een datum (future): publiceren gaat nooit via deze functie, maar via publish_post. Een
 * gepubliceerd bericht weigert de shop hier. Eén POST.
 *
 * Bij een nieuw bericht met workplace_id geeft de shop een bestaand bericht met dezelfde workplace_id terug (bestaand:
 * true) in plaats van een tweede te maken, zodat een herhaling na een time-out geen dubbel bericht geeft.
 */
export default async function savePost(args: Row, ctx: any) {
  const id = args.id === undefined || args.id === null ? undefined : postId(ctx, args.id);
  const body: Row = {};

  const title = line(ctx, args.title, "title", TITLE_MAX, false);
  if (id === undefined && title === undefined) ctx.fail("invalid_input", "A new post needs a title");
  if (title !== undefined) body.titel = title;
  const content = block(ctx, args.content, "content", CONTENT_MAX);
  if (content !== undefined) body.inhoud = content;
  const excerpt = block(ctx, args.excerpt, "excerpt", EXCERPT_MAX);
  if (excerpt !== undefined) body.samenvatting = excerpt.trim();
  if (args.slug !== undefined && args.slug !== null) {
    if (typeof args.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(args.slug) || args.slug.length > 200) ctx.fail("invalid_input", "slug must be lowercase letters, digits and hyphens, e.g. krabpaal-kiezen");
    body.slug = args.slug;
  }
  if (args.categories !== undefined && args.categories !== null) {
    if (!Array.isArray(args.categories) || args.categories.length > 10) ctx.fail("invalid_input", "categories must be a list of at most 10 category ids");
    body.categorieen = (args.categories as unknown[]).map((c, i) => postId(ctx, c, `categories[${i}]`));
  }

  const hasImageId = args.featured_image_id !== undefined && args.featured_image_id !== null;
  const hasImageUrl = args.featured_image_url !== undefined && args.featured_image_url !== null;
  if (hasImageId && hasImageUrl) ctx.fail("invalid_input", "Give featured_image_id or featured_image_url, not both");
  if (hasImageId) {
    if (!Number.isInteger(args.featured_image_id) || args.featured_image_id < 0) ctx.fail("invalid_input", "featured_image_id must be the id of an image in the media library (0 removes the image)");
    body.afbeelding_id = args.featured_image_id;
  }
  if (hasImageUrl) {
    if (typeof args.featured_image_url !== "string" || (args.featured_image_url !== "" && !/^https:\/\/[^\s]{1,1000}$/.test(args.featured_image_url))) ctx.fail("invalid_input", "featured_image_url must be an https address of an image in the shop's media library (\"\" removes the image)");
    body.afbeelding_url = args.featured_image_url;
  }

  if (args.status !== undefined && args.status !== null) {
    if (args.status === "publish") ctx.fail("invalid_input", "save_post never publishes; save as draft and publish with publish_post");
    if (args.status !== "draft" && args.status !== "future") ctx.fail("invalid_input", "status must be draft or future");
    body.status = args.status;
  }
  if (args.date !== undefined && args.date !== null) {
    if (body.status !== "future") ctx.fail("invalid_input", "date is only used with status future");
    body.datum = futureDate(ctx, args.date);
  } else if (body.status === "future" && id === undefined) {
    ctx.fail("invalid_input", "status future needs date");
  }

  const seoTitle = line(ctx, args.seo_title, "seo_title", SEO_TITLE_MAX);
  if (seoTitle !== undefined) body.seo_titel = seoTitle;
  const seoDescription = line(ctx, args.seo_description, "seo_description", SEO_DESCRIPTION_MAX);
  if (seoDescription !== undefined) body.seo_omschrijving = seoDescription;
  const faq = faqList(ctx, args.faq);
  if (faq !== undefined) body.faq = faq;
  if (args.faq_visible !== undefined && args.faq_visible !== null) {
    if (typeof args.faq_visible !== "boolean") ctx.fail("invalid_input", "faq_visible must be true or false");
    body.faq_tonen = args.faq_visible;
  }
  if (args.workplace_id !== undefined && args.workplace_id !== null) {
    if (typeof args.workplace_id !== "string" || !/^[A-Za-z0-9_.:-]{1,100}$/.test(args.workplace_id)) ctx.fail("invalid_input", "workplace_id must be 1 to 100 letters, digits, ., :, - or _");
    body.werkplek_id = args.workplace_id;
  }
  if (id !== undefined && Object.keys(body).length === 0) ctx.fail("invalid_input", "Give at least one field to change");

  try {
    const path = id === undefined ? "/kph/berichten" : `/kph/berichten/${id}`;
    return shapeFullPost((await ctx.request({ method: "POST", path, body })).data ?? {});
  } catch (e: any) {
    failPost(ctx, e, id === undefined ? "The posts route was not found" : `No post with id ${id}`);
  }
}
