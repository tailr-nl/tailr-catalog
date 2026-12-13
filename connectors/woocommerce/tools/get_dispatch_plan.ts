import { posInt, type Row } from "./lib/orders";
import { failPlan, shapePlan } from "./lib/planning";

/**
 * De verzendplanning van één bestelling: per stuk (key) de maker en de geplande verzenddag, plus de revisie die
 * set_dispatch_date nodig heeft. Geen gegevens van de klant.
 */
export default async function getDispatchPlan(args: Row, ctx: any) {
  const orderId = posInt(ctx, args.order_id, "order_id");
  try {
    return shapePlan((await ctx.request({ method: "GET", path: "/kph/planning", query: { order_id: orderId } })).data ?? {});
  } catch (e: any) {
    failPlan(ctx, e, orderId);
  }
}
