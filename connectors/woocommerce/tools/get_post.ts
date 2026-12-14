import type { Row } from "./lib/orders";
import { failPost, postId, shapeFullPost } from "./lib/posts";

/**
 * Eén bericht van de blog van de shop, met de inhoud als HTML, de eigen titel en omschrijving voor Google, de FAQ en
 * een link naar het bericht in het beheer. Eén GET.
 */
export default async function getPost(args: Row, ctx: any) {
  const id = postId(ctx, args.id);
  try {
    return shapeFullPost((await ctx.request({ method: "GET", path: `/kph/berichten/${id}` })).data ?? {});
  } catch (e: any) {
    failPost(ctx, e, `No post with id ${id}`);
  }
}
