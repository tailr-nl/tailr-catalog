/**
 * Abonnementen op meldingen (Subscriptions API v11, met een eigen mediatype).
 *
 * Het adres van Tailr Core bevat een token. Daarom staat er in geen enkel antwoord een bestemming, en
 * geven deze functies nooit de tekst van een fout van bol door: daar kan het adres in staan. Ook het
 * removalToken van bol komt niet terug: daarmee kan iedereen het abonnement zonder login verwijderen.
 */
import { type Row } from "./bol";

const SUBSCRIPTIONS_V11 = "application/vnd.subscriptions.v11+json";
const SUBSCRIPTION_ID = /^[0-9A-Za-z-]{1,64}$/;
/** PUBLIC_URL/hooks/<koppeling>/<token>/<webhook>, zoals Tailr Core het toont */
const TAILR_ADDRESS = /^https:\/\/[^\s/?#@]+(?:\/[^\s?#@]*)?\/hooks\/([a-z0-9-]+)\/[A-Za-z0-9_-]{16,}\/notifications$/;

/** De soorten die bol via een webhook stuurt én die deze connector verwerkt */
export const KINDS = ["ORDER", "SHIPMENT", "PROCESS_STATUS"];

export function subscriptionIdOf(ctx: any, value: unknown): string {
  const s = String(value ?? "").trim();
  if (!SUBSCRIPTION_ID.test(s)) ctx.fail("invalid_input", "subscription_id must be the subscription_id from list_subscriptions");
  return s;
}

/** Van welke koppeling in Tailr Core een adres is, of undefined als het geen adres van Tailr Core is. */
export function connectionOfAddress(address: unknown): string | undefined {
  return typeof address === "string" ? TAILR_ADDRESS.exec(address)?.[1] : undefined;
}

/** Een verzoek aan de Subscriptions API. Elke fout krijgt een vaste melding, zonder de tekst van bol. */
export async function subscriptions(ctx: any, method: "GET" | "POST" | "DELETE", path = "", body?: Row): Promise<Row> {
  try {
    const headers: Row = { accept: SUBSCRIPTIONS_V11 };
    if (body) headers["content-type"] = SUBSCRIPTIONS_V11;
    const res = await ctx.request({ method, path: `/retailer/subscriptions${path}`, headers, ...(body ? { body } : {}) });
    return res?.data && typeof res.data === "object" ? res.data : {};
  } catch (e: any) {
    const status = Number(e?.status ?? 0);
    if (status === 429 || e?.code === "rate_limited") ctx.fail("rate_limited", "bol rate limit reached for subscriptions. Wait a minute and try again.");
    if (status === 401 || status === 403) ctx.fail("source_auth_failed", "bol refused access to subscriptions. Check the API credentials of this connection.");
    // De specificatie en de echte API lopen niet gelijk: een route die er niet is, geeft 405 (of 410)
    if (method === "POST" && (status === 405 || status === 410)) ctx.fail("not_found", `bol does not offer this route for subscriptions (HTTP ${status})`);
    if (status === 404) ctx.fail("not_found", "bol does not know this subscription, see list_subscriptions");
    if (status === 409) ctx.fail("conflict", "bol reports a conflict. Look at list_subscriptions first: the subscription may already exist.");
    if (status >= 400 && status < 500) ctx.fail("invalid_input", `bol refused the request (HTTP ${status})`);
    if (status >= 500) ctx.fail("source_error", `bol has a problem (HTTP ${status}). Look at list_subscriptions before you try again.`);
    // Geen antwoord van bol: alleen de foutcode van Tailr Core, niet de tekst
    ctx.fail(typeof e?.code === "string" ? e.code : "source_error", "The request to bol failed. Look at list_subscriptions before you try again.");
  }
}

/** Het webhookabonnement op precies dit adres, of undefined. Een 404 op de lijst betekent: nog geen enkel abonnement. */
export async function subscriptionAt(ctx: any, address: string): Promise<Row | undefined> {
  let data: Row;
  try {
    data = await subscriptions(ctx, "GET");
  } catch (e: any) {
    if (e?.code === "not_found") return undefined;
    throw e;
  }
  const list: Row[] = Array.isArray(data.subscriptions) ? data.subscriptions : [];
  return list.find((s) => s?.subscriptionType === "WEBHOOK" && s.eventDestination === address && s.id);
}

/** Waarom bol een abonnement uitzette, alleen als er niets van het adres in kan staan. */
function reasonOf(reason: unknown): string | null {
  if (typeof reason !== "string" || !/^[A-Za-z0-9 ()'",.:-]{1,200}$/.test(reason)) return null;
  // Een webadres, hostnaam of token: een punt midden in een woord, of een erg lang woord
  return /\w\.\w|:\S|[^ ]{20,}/.test(reason) ? null : reason;
}

/** Eén abonnement zonder bestemming, identity en removalToken. */
export function shapeSubscription(ctx: any, s: Row): Row {
  const connection = connectionOfAddress(s.eventDestination);
  return {
    subscription_id: s.id ?? null,
    kinds: Array.isArray(s.resources) ? s.resources : [],
    destination_type: s.subscriptionType ?? null,
    for_this_connection: connection !== undefined && connection === ctx.connection?.slug,
    enabled: s.enabled !== false,
    ...(s.autoDisabledReason ? { disabled_by_bol: true, disabled_reason: reasonOf(s.autoDisabledReason) } : {}),
  };
}
