import { choices, moment } from "./lib/choices";

const TYPES = ["morning", "standard", "evening"];
const OPTIONS = ["signature", "only_recipient"];

/** Bezorgdagen en tijdvakken van PostNL aan huis. Alleen keuzes die create_package ook aanneemt. */
export default async function deliveryOptions(args: any, ctx: any) {
  if (args.cc !== "NL") ctx.fail("invalid_input", "Delivery options are supported for a recipient in the Netherlands (NL). Use pickup_locations for Belgium.");
  const rows = await choices(ctx, args, "/delivery_options", "deliveries");
  const options = [];
  for (const row of rows) {
    const date = moment(row?.date)?.slice(0, 10);
    if (!date || !Array.isArray(row.possibilities)) continue;
    for (const p of row.possibilities) {
      // De voorbeelden in de documentatie noemen dit veld "name", de OpenAPI-beschrijving "type"
      const type = p?.type ?? p?.name;
      if (!TYPES.includes(type) || (p.package_type != null && p.package_type !== "package")) continue;
      const time = (name: string) => moment(p.delivery_time_frames?.find?.((f: any) => (f?.type ?? f?.name) === name)?.date_time)?.slice(11) ?? null;
      const allowed: Record<string, boolean[]> = {};
      for (const o of Array.isArray(p.shipment_options) ? p.shipment_options : []) {
        if (OPTIONS.includes(o?.name) && Array.isArray(o.schema?.enum)) allowed[o.name] = o.schema.enum.filter((v: unknown) => typeof v === "boolean");
      }
      options.push({ delivery_type: type, delivery_date: date, from: time("start"), to: time("end"), allowed_values: allowed });
    }
  }
  return { options };
}
