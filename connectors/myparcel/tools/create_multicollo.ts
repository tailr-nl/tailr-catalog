import { create } from "./lib/myparcel";

export default async function createMulticollo(args: any, ctx: any) {
  return create(ctx, args, false, true);
}
