import { posInt, type Row } from "./lib/orders";
import { failQuote, shapeQuote } from "./lib/quotes";

/**
 * Eén offerte (uit create_quote): status, totaal en de betaallink zolang de klant nog kan betalen. Op order_id, of op
 * de operation_id van create_quote: zo vind je een offerte terug als het antwoord van create_quote verloren ging.
 */
export default async function getQuote(args: Row, ctx: any) {
  const byOp = args.operation_id !== undefined;
  if (byOp === (args.order_id !== undefined)) ctx.fail("invalid_input", "give either order_id or operation_id");
  let query: Row;
  if (byOp) {
    if (typeof args.operation_id !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(args.operation_id)) ctx.fail("invalid_input", "operation_id must be the operation_id given to create_quote");
    query = { operation_id: args.operation_id };
  } else {
    query = { order_id: posInt(ctx, args.order_id, "order_id") };
  }
  try {
    return shapeQuote((await ctx.request({ method: "GET", path: "/kph/offerte", query })).data ?? {});
  } catch (e: any) {
    failQuote(ctx, e, byOp ? "No quote with this operation_id" : `No quote with id ${query.order_id}`);
  }
}
