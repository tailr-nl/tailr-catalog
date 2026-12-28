import { multicollo } from "./lib/multicollo";

export default async function getMulticollo(args: any, ctx: any) {
  return multicollo(ctx, args);
}
