import { choices, moment } from "./lib/choices";

const FIELDS = ["street", "number", "number_suffix", "postal_code", "city", "cc"];
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value : null);

/** Ophaalpunten van PostNL bij een adres. pickup_location kan ongewijzigd naar create_package. */
export default async function pickupLocations(args: any, ctx: any) {
  const rows = await choices(ctx, args, "/pickup_locations", "pickup_locations");
  const locations = [];
  for (const row of rows) {
    // Alleen gewoon ophalen (4), niet het vroege ophalen (5)
    const pickup = Array.isArray(row?.possibilities) ? row.possibilities.find((p: any) => p?.delivery_type_id === 4) : undefined;
    const from = moment(pickup?.moment?.start);
    const { location, address } = row ?? {};
    if (!pickup || !text(location?.location_name) || !text(location?.location_code) || !address) continue;
    const pickup_location: Record<string, string> = { location_name: location.location_name, location_code: location.location_code };
    if (text(location.retail_network_id)) pickup_location.retail_network_id = location.retail_network_id;
    for (const field of FIELDS) if (text(address[field])) pickup_location[field] = address[field];
    const opening_hours: Record<string, string[]> = {};
    for (const day of DAYS) {
      const hours = location.opening_hours?.[day];
      opening_hours[day] = (Array.isArray(hours) ? hours : [])
        .map((h: any) => [moment(h?.start), moment(h?.end)])
        .filter(([start, end]) => start && end)
        .map(([start, end]) => `${start!.slice(11)}-${end!.slice(11)}`);
    }
    locations.push({
      pickup_location, delivery_date: from?.slice(0, 10) ?? null, available_from: from?.slice(11) ?? null,
      type: text(location.type), distance: text(location.distance), latitude: text(location.latitude), longitude: text(location.longitude), opening_hours,
    });
  }
  return { locations };
}
