import { oneOf, type Row } from "./lib/bol";
import { KINDS, connectionOfAddress, shapeSubscription, subscriptions } from "./lib/subscriptions";

/**
 * Een abonnement maken op het adres van Tailr Core. Alleen voor de API: het adres bevat een token, dus
 * de beheerder vult het zelf in, buiten de AI om. Een ander adres weigeren we, zodat deze functie
 * geen weg is om meldingen ergens anders heen te sturen. Het adres staat in geen enkele melding.
 */
export default async function createSubscription(args: Row, ctx: any) {
  const address = typeof args.address === "string" ? args.address.trim() : "";
  const connection = connectionOfAddress(address);
  if (!connection) ctx.fail("invalid_input", "address must be the complete webhook address that Tailr Core shows for this connection: it starts with https:// and ends with /notifications");
  if (ctx.connection?.slug !== connection) ctx.fail("invalid_input", "address belongs to another connection in Tailr Core. Use the address of this connection");

  const given = args.kinds ?? KINDS;
  if (!Array.isArray(given) || !given.length) ctx.fail("invalid_input", `kinds must be a list with one or more of ${KINDS.join(", ")}`);
  const kinds = [...new Set(given.map((kind) => oneOf(ctx, kind || "?", "kinds", KINDS, "")))];

  const created = await subscriptions(ctx, "POST", "/with-removal-token", { resources: kinds, eventDestination: address, subscriptionType: "WEBHOOK" });
  return shapeSubscription(ctx, { resources: kinds, subscriptionType: "WEBHOOK", ...created, eventDestination: address });
}
