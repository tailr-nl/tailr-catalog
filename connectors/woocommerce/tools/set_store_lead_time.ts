import { CHOICES, leadTime } from "./lib/lead_time";

export default async function setStoreLeadTime(args: { choice?: string }, ctx: any) {
  const { choice } = args;
  if (!choice || !CHOICES.has(choice)) {
    ctx.fail("invalid_input", "Choose 2-5d, 1-2w, 2-3w, 3-4w or 4-5w.");
  }
  const stand = leadTime((await ctx.request({ method: "POST", path: "/kph/levertijd", body: { choice } })).data, ctx);
  if (stand.choice !== choice) ctx.fail("source_error", "WooCommerce did not return the requested lead time.");
  return stand;
}
