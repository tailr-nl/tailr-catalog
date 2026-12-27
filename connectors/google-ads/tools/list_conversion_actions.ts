export default async function listConversionActions(_args: unknown, ctx: any) {
  const account = String(ctx.vars.CUSTOMER_ID ?? "");
  const manager = String(ctx.vars.LOGIN_CUSTOMER_ID ?? "");
  if (!/^\d{10}$/.test(account) || (manager && !/^\d{10}$/.test(manager))) {
    ctx.fail("invalid_input", "Use a ten-digit Ads account number without hyphens.");
  }
  const actions = [];
  let pageToken = "";
  for (let page = 0; page < 5; page++) {
    // The account is part of baseUrl, so every page comes from the account in the settings.
    // A declarative readsWithPost tool keeps this search available to read-only apps.
    const response = await ctx.call("conversion_action_page", {
      ...(manager ? { manager } : {}), ...(pageToken ? { pageToken } : {}),
    });
    const data = response?.data ?? response;
    if (!data || !Array.isArray(data.results ?? [])) ctx.fail("source_error", "Invalid Ads response");
    for (const { conversionAction: a } of data.results ?? []) {
      if (!a?.id) ctx.fail("source_error", "Missing conversion action");
      actions.push({
        id: a.id, name: a.name, status: a.status, category: a.category, type: a.type,
        primary: a.primaryForGoal ?? null, event: a.googleAnalytics4Settings?.eventName ?? null,
        property: a.googleAnalytics4Settings?.propertyId ?? null,
      });
    }
    pageToken = data.nextPageToken;
    if (!pageToken) return { account, actions, complete: true };
  }
  return { account, actions, complete: false };
}
