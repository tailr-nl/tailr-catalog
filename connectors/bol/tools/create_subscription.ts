import { oneOf, type Row } from "./lib/bol";
import { KINDS, connectionOfAddress, shapeSubscription, subscriptionAt, subscriptions } from "./lib/subscriptions";

/** Zo vaak zoeken we het nieuwe abonnement op; bol kan het iets later tonen */
const LOOKS = 3;

/**
 * Een abonnement maken op het adres van Tailr Core. Tailr Core roept deze functie zelf aan als de
 * beheerder webhooks aanzet of het adres vervangt (register in connector.json). Alleen voor de API:
 * het adres bevat een token. Een ander adres weigeren we, zodat deze functie geen weg is om meldingen
 * ergens anders heen te sturen. Het adres staat in geen enkele melding.
 *
 * Veilig te herhalen: bestaat er al een abonnement op precies dit adres, dan komt er geen tweede bij.
 * Andere abonnementen, ook een ouder van deze koppeling, blijven staan. Het oude meldt Tailr Core zelf
 * af op id, pas als het nieuwe er is.
 */
export default async function createSubscription(args: Row, ctx: any) {
  const address = typeof args.address === "string" ? args.address.trim() : "";
  const connection = connectionOfAddress(address);
  if (!connection) ctx.fail("invalid_input", "address must be the complete webhook address that Tailr Core shows for this connection: it starts with https:// and ends with /notifications");
  if (ctx.connection?.slug !== connection) ctx.fail("invalid_input", "address belongs to another connection in Tailr Core. Use the address of this connection");

  // Zonder ctx.webhook is het een oudere Tailr Core, die het adres niet meegeeft
  if (ctx.webhook && address !== ctx.webhook.expectedAddress) ctx.fail("invalid_input", "address is not the address that Tailr Core is registering. Turn on webhooks on the page of the connection: Tailr Core then calls this function itself");

  const given = args.kinds ?? KINDS;
  if (!Array.isArray(given) || !given.length) ctx.fail("invalid_input", `kinds must be a list with one or more of ${KINDS.join(", ")}`);
  const kinds = [...new Set(given.map((kind) => oneOf(ctx, kind || "?", "kinds", KINDS, "")))];

  const existing = await subscriptionAt(ctx, address);
  if (existing) {
    const same = existing.enabled !== false && existing.resources?.length === kinds.length && kinds.every((kind) => existing.resources.includes(kind));
    if (!same) ctx.fail("conflict", "bol already has a subscription on this address, but it is off or has other kinds. Look at list_subscriptions and delete that subscription first.");
    return shapeSubscription(ctx, existing);
  }

  const created = await create(ctx, { resources: kinds, eventDestination: address, subscriptionType: "WEBHOOK" });
  // Deze route geeft geen id terug (204): dat staat in de lijst. Zonder id kan Tailr Core niet afmelden
  let id = created.id;
  for (let look = 0; !id && look < LOOKS; look++) id = (await subscriptionAt(ctx, address))?.id;
  if (!id) ctx.fail("source_error", "bol accepted the subscription but did not return its id. Look at list_subscriptions before you try again.");
  return shapeSubscription(ctx, { resources: kinds, subscriptionType: "WEBHOOK", ...created, id, eventDestination: address });
}

/**
 * bol noemt POST /retailer/subscriptions verouderd en wijst naar /with-removal-token, maar de echte API
 * weigert die nieuwe route nog met 405 (20 december 2026). Daarom eerst de route die werkt. Haalt bol hem
 * weg, dan de nieuwe: bij een route die er niet is, is er niets aangemaakt.
 */
async function create(ctx: any, body: Row): Promise<Row> {
  try {
    return await subscriptions(ctx, "POST", "", body);
  } catch (e: any) {
    if (e?.code !== "not_found") throw e;
    return await subscriptions(ctx, "POST", "/with-removal-token", body);
  }
}
