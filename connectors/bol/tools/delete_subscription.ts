import { type Row } from "./lib/bol";
import { subscriptionIdOf, subscriptions } from "./lib/subscriptions";

/** Een abonnement verwijderen. bol stuurt er daarna geen meldingen meer voor. */
export default async function deleteSubscription(args: Row, ctx: any) {
  const id = subscriptionIdOf(ctx, args.subscription_id);
  await subscriptions(ctx, "DELETE", `/${id}`);
  return { deleted: true, subscription_id: id };
}
