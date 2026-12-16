import { leadTime } from "./lib/lead_time";

export default async function getStoreLeadTime(_args: unknown, ctx: any) {
  return leadTime((await ctx.request({ method: "GET", path: "/kph/levertijd" })).data, ctx);
}
