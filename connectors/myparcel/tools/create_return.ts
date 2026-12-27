import { createReturn } from "./lib/myparcel";

export default async function createReturnShipment(args: any, ctx: any) {
  return createReturn(ctx, args);
}
