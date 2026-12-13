import { posInt, type Row } from "./lib/orders";
import { failPlan, isDate, shapePlan } from "./lib/planning";

/**
 * Plant alle stukken van één bestelling op één verzenddag, elk bij zijn eigen maker. De verzendplanning van de
 * shop doet de rest: verzendmoment per maker en dag, status kph-planned als alles is ingepland, een interne
 * notitie (de klant krijgt niets). revision komt uit get_dispatch_plan: is de bestelling intussen veranderd,
 * dan weigert de shop. Eén POST; het antwoord is de nieuwe planning.
 */
export default async function setDispatchDate(args: Row, ctx: any) {
  const orderId = posInt(ctx, args.order_id, "order_id");
  if (!isDate(args.date)) ctx.fail("invalid_input", "date must be a date as YYYY-MM-DD, today or later");
  if (typeof ctx.today === "string" && isDate(ctx.today) && args.date < ctx.today) ctx.fail("invalid_input", `date ${args.date} is in the past (today is ${ctx.today})`);
  if (typeof args.revision !== "string" || !/^[A-Za-z0-9]{1,128}$/.test(args.revision)) ctx.fail("invalid_input", "revision must be the revision from get_dispatch_plan");
  try {
    const body = { order_id: orderId, date: args.date, revision: args.revision };
    return shapePlan((await ctx.request({ method: "POST", path: "/kph/planning", body })).data ?? {});
  } catch (e: any) {
    failPlan(ctx, e, orderId);
  }
}
