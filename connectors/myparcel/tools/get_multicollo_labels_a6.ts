import { multicolloLabels } from "./lib/multicollo";

export default async function getMulticolloLabels(args: any, ctx: any) {
  return multicolloLabels(ctx, args);
}
