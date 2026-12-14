import type { Row } from "./lib/orders";
import { failPost, postId, shapeFullPost } from "./lib/posts";

/**
 * Publiceert een concept of ingepland bericht nu op de blog van de shop. Alleen met confirm: true, zodat publiceren
 * altijd een bewuste, aparte stap is (Tailr Core kan op deze functie een eigen recht en een bevestiging zetten).
 * Een bericht dat al gepubliceerd is blijft zoals het is (al_gepubliceerd: true). Eén POST.
 */
export default async function publishPost(args: Row, ctx: any) {
  const id = postId(ctx, args.id);
  if (args.confirm !== true) ctx.fail("invalid_input", "confirm must be true: publishing puts the post live on the shop's site");
  try {
    return shapeFullPost((await ctx.request({ method: "POST", path: `/kph/berichten/${id}/publiceren`, body: { bevestigd: true } })).data ?? {});
  } catch (e: any) {
    failPost(ctx, e, `No post with id ${id}`);
  }
}
