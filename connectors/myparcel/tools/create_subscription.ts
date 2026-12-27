import { HOOK, allSubscriptions, connectionOfAddress, shapeSubscription, subscriptions } from "./lib/subscriptions";

/**
 * De webhook voor statuswijzigingen aanmelden op het adres van Tailr Core. Tailr Core roept dit zelf aan
 * als de beheerder webhooks aanzet of het adres vervangt (register in connector.json).
 *
 * MyParcel kent per winkel één webhook per soort: een nieuwe overschrijft de bestaande. Staat er een van
 * een ander systeem, dan stoppen we. Een eerdere van deze koppeling mag wel worden overschreven.
 */
export default async function createSubscription(args: any, ctx: any) {
  const address = typeof args.address === "string" ? args.address.trim() : "";
  const connection = connectionOfAddress(address);
  if (!connection) ctx.fail("invalid_input", "address must be the complete webhook address of Tailr Core for this connection");
  if (ctx.connection?.slug !== connection) ctx.fail("invalid_input", "address belongs to another connection in Tailr Core");
  // Zonder ctx.webhook is het een oudere Tailr Core, die het adres niet meegeeft
  if (ctx.webhook && address !== ctx.webhook.expectedAddress) ctx.fail("invalid_input", "address is not the address that Tailr Core is registering. Turn on webhooks on the page of the connection: Tailr Core then calls this function itself");
  // MyParcel vraagt een adres in kleine letters. Met hoofdletters in het token zou elk bericht kunnen worden geweigerd.
  if (address !== address.toLowerCase()) ctx.fail("invalid_input", "MyParcel only accepts lowercase addresses. Update Tailr Core first: older versions put capitals in the address.");

  const existing = (await allSubscriptions(ctx)).filter((s) => s?.hook === HOOK);
  if (existing.some((s) => !shapeSubscription(ctx, s).for_this_connection)) {
    ctx.fail("conflict", "Another system already receives shipment status changes from MyParcel. Registering would silently replace it. Look at list_subscriptions and remove that webhook first if it is no longer needed.");
  }

  const created = await subscriptions(ctx, "POST", "", { data: { webhook_subscriptions: [{ hook: HOOK, url: address }] } });
  const id = Array.isArray(created.ids) && created.ids.length === 1 ? created.ids[0]?.id : undefined;
  if (!Number.isSafeInteger(id) || id < 1) ctx.fail("source_error", "MyParcel accepted the webhook but did not return its id. Look at list_subscriptions before you try again.");
  return shapeSubscription(ctx, { id, hook: HOOK, url: address });
}
