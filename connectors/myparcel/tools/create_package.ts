import { create } from "./lib/myparcel";

export default async function createShipment(args: any, ctx: any) {
  return create(ctx, args, false);
}
