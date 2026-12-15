import { DP_V1, get, type Row } from "./lib/bol";

/**
 * Eigen leverprofielen van de winkel (Delivery Promise API v1), voor MY_DELIVERY_PROMISE bij
 * een aanbieding (profile_id). Per profiel de werkdagen met het laatste besteltijdstip.
 */
export default async function listDeliveryProfiles(_args: Row, ctx: any) {
  const data = await get(ctx, "/retailer/delivery-promise/profiles", undefined, DP_V1);
  const profiles: Row[] = Array.isArray(data.profiles) ? data.profiles : [];
  return {
    count: profiles.length,
    profiles: profiles.map((p) => ({
      profile_id: p.profileId ?? null,
      name: p.name ?? null,
      is_default: p.isDefault ?? false,
      working_days: (Array.isArray(p.workingDays) ? p.workingDays : []).map((d: Row) => ({
        day: d.dayOfWeek ?? null,
        delivery_day: d.isDeliveryDay ?? null,
        latest_order_time: d.latestOrderTime ?? null,
        min_carrier_days: d.minCarrierDeliveryDays ?? null,
        max_carrier_days: d.maxCarrierDeliveryDays ?? null,
      })),
    })),
  };
}
