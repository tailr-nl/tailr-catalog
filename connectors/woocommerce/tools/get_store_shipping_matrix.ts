import { matrixResult, route } from "./lib/store_shipping_matrix";

export default async function getStoreShippingMatrix(_args: unknown, ctx: any) {
  return matrixResult((await ctx.request({ method: "GET", path: route })).data, ctx);
}
