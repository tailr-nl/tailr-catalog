import { book } from "./lib/label";

export default async function bookShipment(args: any, ctx: any) {
  return book(ctx, args, false);
}
