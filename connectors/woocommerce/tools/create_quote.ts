import type { Row } from "./lib/orders";
import { failQuote, shapeQuote } from "./lib/quotes";

/**
 * Maakt een offerte op maat: een onbetaalde bestelling van het maatwerkproduct van de shop, in de offertestatus,
 * met de omschrijving en precies dit totaal inclusief btw. De klant krijgt niets: de link komt in het antwoord, en de
 * gebruiker stuurt hem zelf. Op de betaalpagina vult de klant zelf het adres in. Dezelfde operation_id geeft altijd
 * dezelfde offerte terug, ook bij een herhaling na een time-out. Eén POST.
 */
export default async function createQuote(args: Row, ctx: any) {
  const email = typeof args.email === "string" ? args.email.trim() : "";
  if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) ctx.fail("invalid_input", "email must be the customer's e-mail address");
  const description = typeof args.description === "string" ? args.description.trim() : "";
  if (!description || description.length > 2000) ctx.fail("invalid_input", "description must be 1 to 2000 characters");
  const total = typeof args.total_incl_vat === "number" ? args.total_incl_vat.toFixed(2) : typeof args.total_incl_vat === "string" ? args.total_incl_vat.trim().replace(",", ".") : "";
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(total) || Number(total) <= 0 || Number(total) > 100000) ctx.fail("invalid_input", "total_incl_vat must be an amount in EUR including VAT, more than 0 and at most 100000, e.g. \"1250.00\"");
  if (args.delivery !== "pickup" && args.delivery !== "delivery") ctx.fail("invalid_input", "delivery must be pickup or delivery");
  if (typeof args.operation_id !== "string" || !/^[A-Za-z0-9_-]{8,100}$/.test(args.operation_id)) ctx.fail("invalid_input", "operation_id must be 8 to 100 letters, digits, - or _, and unique per quote");
  try {
    const body = { email, description, total: Number(total).toFixed(2), delivery: args.delivery, operation_id: args.operation_id };
    return shapeQuote((await ctx.request({ method: "POST", path: "/kph/offerte", body })).data ?? {});
  } catch (e: any) {
    failQuote(ctx, e, "The quote route was not found");
  }
}
