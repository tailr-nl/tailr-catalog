import { bookMulticollo } from "./lib/multicollo";

export default async function bookMulticolloShipment(args: any, ctx: any) {
  return bookMulticollo(ctx, args);
}
