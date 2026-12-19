import { type Row } from "./lib/bol";
import { shapeSubscription, subscriptions } from "./lib/subscriptions";

/** Alle abonnementen van de winkel, ook die van andere pakketten. Het adres staat er bewust niet bij. */
export default async function listSubscriptions(_args: Row, ctx: any) {
  const data = await subscriptions(ctx, "GET");
  const list: Row[] = Array.isArray(data.subscriptions) ? data.subscriptions : [];
  return { count: list.length, subscriptions: list.map((s) => shapeSubscription(ctx, s)) };
}
