/**
 * Een webhook maken bij Mollie, op het adres van Tailr Core. Tailr Core roept deze functie zelf aan als de
 * beheerder webhooks aanzet of het adres vervangt (register in connector.json), en haalt het id en het
 * webhookgeheim uit het antwoord. Een ander adres neemt de functie niet aan. Het adres staat in geen
 * enkele melding en niet in het antwoord.
 */
export default async function createWebhook(args: any, ctx: any) {
  // Zonder ctx.webhook is het een oudere Tailr Core, die het adres niet meegeeft
  if (ctx.webhook && args.url !== ctx.webhook.expectedAddress) {
    ctx.fail("invalid_input", "url must be the webhook address that Tailr Core is registering. Turn on webhooks on the page of the connection: Tailr Core then calls this function itself.");
  }
  const { data } = await ctx.request({ method: "POST", path: "/webhooks", body: { name: args.name, url: args.url, eventTypes: args.eventTypes } });
  if (!data || typeof data !== "object" || typeof data.id !== "string") {
    ctx.fail("source_error", "Mollie accepted the webhook but did not return its id. Look at list_webhooks before you try again.");
  }
  const { url: _address, ...webhook } = data;
  return webhook;
}
