/**
 * Webhooks bij MyParcel (/webhook_subscriptions).
 *
 * Het adres van Tailr Core bevat een token. Daarom staat er in geen enkel antwoord een adres, en geven
 * deze functies nooit de fouttekst van MyParcel door: daar kan het adres in staan.
 */
type Row = Record<string, any>;

export const HOOK = "shipment_status_change";
/** PUBLIC_URL/hooks/<koppeling>/<token>/<webhook>, zoals Tailr Core het maakt */
const TAILR_ADDRESS = /^https:\/\/[^\s/?#@]+(?:\/[^\s?#@]*)?\/hooks\/([a-z0-9-]+)\/[A-Za-z0-9_-]{16,}\/shipments$/;

/** Van welke koppeling in Tailr Core een adres is, of undefined als het geen adres van Tailr Core is. */
export function connectionOfAddress(address: unknown): string | undefined {
  return typeof address === "string" ? TAILR_ADDRESS.exec(address)?.[1] : undefined;
}

export function subscriptionId(ctx: any, value: unknown): string {
  const id = String(value ?? "").trim();
  if (!/^[1-9][0-9]{0,15}$/.test(id)) ctx.fail("invalid_input", "subscription_id must be the subscription_id from list_subscriptions");
  return id;
}

/** Een verzoek aan MyParcel. Elke fout krijgt een vaste melding, zonder de tekst van MyParcel. */
export async function subscriptions(ctx: any, method: "GET" | "POST" | "DELETE", path = "", body?: Row): Promise<Row> {
  try {
    const res = await ctx.request({
      method, path: `/webhook_subscriptions${path}`,
      ...(body ? { headers: { "content-type": "application/json; charset=utf-8" }, body } : {}),
    });
    return res?.data?.data && typeof res.data.data === "object" ? res.data.data : {};
  } catch (e: any) {
    const status = Number(e?.status ?? 0);
    if (status === 429 || e?.code === "rate_limited") ctx.fail("rate_limited", "MyParcel rate limit reached. Wait a minute and try again.");
    if (status === 401 || status === 403) ctx.fail("source_auth_failed", "MyParcel refused access to webhooks. Check the API key of this connection.");
    if (status === 404) ctx.fail("not_found", "MyParcel does not know this webhook, see list_subscriptions");
    if (status >= 400 && status < 500) ctx.fail("invalid_input", `MyParcel refused the request (HTTP ${status})`);
    // 5xx of geen antwoord: MyParcel kan het verzoek toch hebben uitgevoerd
    ctx.fail(typeof e?.code === "string" ? e.code : "source_error", "The request to MyParcel failed. Look at list_subscriptions before you try again.");
  }
}

/** Alle webhooks van het account. Een 404 op de lijst betekent: er is er nog geen. */
export async function allSubscriptions(ctx: any): Promise<Row[]> {
  let data: Row;
  try {
    data = await subscriptions(ctx, "GET");
  } catch (e: any) {
    if (e?.code === "not_found") return [];
    throw e;
  }
  if (!Array.isArray(data.webhook_subscriptions)) ctx.fail("source_error", "MyParcel returned an unexpected list of webhooks.");
  return data.webhook_subscriptions;
}

/** Eén webhook zonder adres. */
export function shapeSubscription(ctx: any, s: Row): Row {
  const connection = connectionOfAddress(s?.url);
  return {
    subscription_id: s?.id == null ? null : String(s.id),
    hook: typeof s?.hook === "string" && /^[a-z_]{1,60}$/.test(s.hook) ? s.hook : null,
    for_this_connection: connection !== undefined && connection === ctx.connection?.slug,
  };
}
