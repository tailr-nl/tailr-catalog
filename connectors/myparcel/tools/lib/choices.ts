import { request } from "./myparcel";

type Row = Record<string, any>;

/** Postcode en huisnummer van de ontvanger, zoals /delivery_options en /pickup_locations ze vragen. */
export function place(ctx: any, args: Row) {
  const { cc, postal_code, number } = args;
  if (!["NL", "BE"].includes(cc) || !/^[0-9]{4}([A-Z]{2})?$/.test(postal_code) || !/^[0-9]{1,10}$/.test(number)) {
    ctx.fail("invalid_input", "Check postcode and house number.");
  }
  return { cc, postal_code, number };
}

/** De keuzes van PostNL opvragen, in versie 2.0 van het antwoord. */
export async function choices(ctx: any, args: Row, path: string, list: string): Promise<Row[]> {
  const query: Row = { platform: "myparcel", carrier: "postnl", package_type: "package", ...place(ctx, args) };
  for (const [name, param, min] of [["days_ahead", "deliverydays_window", 1], ["dropoff_delay", "dropoff_delay", 0]] as const) {
    const value = args[name];
    if (value == null) continue;
    if (!Number.isInteger(value) || value < min || value > 14) ctx.fail("invalid_input", `${name} must be a whole number from ${min} to 14.`);
    query[param] = value;
  }
  const res = await request(ctx, { method: "GET", path, query, headers: { accept: "application/json;charset=utf-8;version=2.0" } });
  const rows = res.data?.data?.[list];
  if (!Array.isArray(rows)) ctx.fail("upstream_error", "MyParcel returned an unexpected answer.");
  return rows;
}

/** "2020-02-13 16:00:00.000000" wordt "2020-02-13 16:00". */
export function moment(value: any): string | null {
  const text = value?.date;
  return typeof text === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(text) ? text.slice(0, 16) : null;
}
