import { place } from "./lib/choices";
import { request } from "./lib/myparcel";

export default async function palletDates(args: any, ctx: any) {
  const res = await request(ctx, { method: "GET", path: "/delivery_options",
    query: { ...place(ctx, args), carrier: "cheapcargo" } });
  const slots = res.data?.data?.delivery;
  if (!Array.isArray(slots)) return { dates: [] };
  const dates: string[] = [];
  for (const slot of slots) {
    const day = slot?.time?.[0]?.collect_date?.date;
    if (typeof day === "string" && /^\d{4}-\d{2}-\d{2}/.test(day)) dates.push(day.slice(0, 10));
  }
  return { dates };
}
