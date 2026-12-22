import { request } from "./lib/myparcel";

export default async function palletDates(args: any, ctx: any) {
  const { cc, postal_code, number } = args;
  if (!["NL", "BE"].includes(cc) || !/^[0-9]{4}([A-Z]{2})?$/.test(postal_code) || !/^[0-9]{1,10}$/.test(number)) {
    ctx.fail("invalid_input", "Check postcode and house number.");
  }
  const res = await request(ctx, { method: "GET", path: "/delivery_options",
    query: { cc, postal_code, number, carrier: "cheapcargo" } });
  const slots = res.data?.data?.delivery;
  if (!Array.isArray(slots)) return { dates: [] };
  const dates: string[] = [];
  for (const slot of slots) {
    const day = slot?.time?.[0]?.collect_date?.date;
    if (typeof day === "string" && /^\d{4}-\d{2}-\d{2}/.test(day)) dates.push(day.slice(0, 10));
  }
  return { dates };
}
