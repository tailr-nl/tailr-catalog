import { type Row } from "./lib/bol";
import { subscriptionIdOf, subscriptions } from "./lib/subscriptions";

/** bol een testbericht laten sturen. Er hoort geen bestelling bij, dus Tailr Core toont het als Genegeerd (Ignored). */
export default async function testSubscription(args: Row, ctx: any) {
  const id = subscriptionIdOf(ctx, args.subscription_id);
  await subscriptions(ctx, "POST", `/test/${id}`);
  return { sent: true, subscription_id: id };
}
