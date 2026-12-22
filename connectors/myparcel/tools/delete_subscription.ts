import { subscriptionId, subscriptions } from "./lib/subscriptions";

/** Een webhook verwijderen. MyParcel stuurt er daarna geen berichten meer voor. */
export default async function deleteSubscription(args: any, ctx: any) {
  const id = subscriptionId(ctx, args.subscription_id);
  await subscriptions(ctx, "DELETE", `/${id}`);
  return { deleted: true, subscription_id: id };
}
