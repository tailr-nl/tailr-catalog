import { accountOf, priceOf, rethrow, type Row } from "./lib/merchant";

export default async function getShippingSettings(args: Row, ctx: any) {
  const account = accountOf(ctx, args.account);
  let data;
  try {
    data = (await ctx.request({ method: "GET", path: `/accounts/v1/accounts/${account}/shippingSettings` })).data;
  } catch (e) {
    rethrow(ctx, e);
  }
  if (!data || !Array.isArray(data.services ?? [])) ctx.fail("source_error", "Invalid shipping settings");
  // Only service and rate information, never warehouse addresses or the postal code a carrier rate starts from.
  const services = (data.services ?? []).map((s: Row) => ({
    name: s.serviceName, active: s.active === true, countries: s.deliveryCountries ?? [],
    currency: s.currencyCode, minimum: priceOf(s.minimumOrderValue),
    conditional: Boolean(s.minimumOrderValueTable || s.minimumOrderValue || s.loyaltyPrograms?.length),
    rates: (s.rateGroups ?? []).map((g: Row) => ({
      labels: g.applicableShippingLabels ?? [], price: priceOf(g.singleValue?.flatRate),
      rule: g.singleValue ?? null, table: g.mainTable ?? null,
      subtables: g.subtables ?? [],
      carriers: (g.carrierRates ?? []).map((c: Row) => ({
        name: c.name, carrier: c.carrier, carrierService: c.carrierService,
        percentageAdjustment: c.percentageAdjustment, flatAdjustment: c.flatAdjustment,
      })),
    })),
  }));
  return { account, services };
}
