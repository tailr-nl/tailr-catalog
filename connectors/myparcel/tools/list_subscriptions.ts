import { allSubscriptions, shapeSubscription } from "./lib/subscriptions";

/** Alle webhooks van het account, ook die van andere systemen. Het adres staat er bewust niet bij. */
export default async function listSubscriptions(_args: any, ctx: any) {
  const list = await allSubscriptions(ctx);
  return { count: list.length, subscriptions: list.map((s) => shapeSubscription(ctx, s)) };
}
