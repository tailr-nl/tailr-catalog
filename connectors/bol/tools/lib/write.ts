/**
 * Invoer voor de schrijffuncties van de aanbiedingen (Offer API v11): controleren en omzetten
 * naar de velden van bol. Elke fout is invalid_input met een Engelse melding, vóór er iets naar
 * bol gaat.
 *
 * Levertijd (fulfilment, alleen FBR):
 * - BOL_DELIVERY_PROMISE: min_days en max_days uit de vaste keuzes van bol (zie DELIVERY).
 *   Binnen 24 uur (0 en 1) vraagt bol ook het laatste besteltijdstip, een heel uur van 12:00
 *   tot en met 23:00 (ultimate_order_time). Bij de andere keuzes hoort dat niet.
 * - MY_DELIVERY_PROMISE: profile_id van een eigen leverprofiel (list_delivery_profiles).
 */
import { type Row } from "./bol";

const UUIDISH = /^[0-9A-Za-z-]{1,64}$/;
const HOUR = /^(1[2-9]|2[0-3]):00$/;

/** De vaste levertijden van bol (minimumDaysToCustomer, maximumDaysToCustomer). */
export const DELIVERY: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 5],
  [4, 8],
  [1, 8],
];
const CHOICES = DELIVERY.map(([a, b]) => `${a}-${b}`).join(", ");

/** Staat van het product. NEW, of een staat van tweedehands (zoals bij get_commission). */
const SECONDHAND = ["AS_NEW", "GOOD", "REASONABLE", "MODERATE"];

const given = (v: unknown) => v !== undefined && v !== null && v !== "";

export function hasDelivery(args: Row): boolean {
  return [args.min_days, args.max_days, args.ultimate_order_time, args.profile_id].some(given);
}

/** condition: NEW (standaard), of AS_NEW, GOOD, REASONABLE, MODERATE voor tweedehands. */
export function conditionOf(ctx: any, value: unknown): Row {
  if (!given(value)) return { category: "NEW" };
  const s = String(value).trim().toUpperCase();
  if (s === "NEW") return { category: "NEW" };
  if (SECONDHAND.includes(s)) return { category: "SECONDHAND", state: s };
  ctx.fail("invalid_input", `condition must be NEW (default) or, for second-hand, one of ${SECONDHAND.join(", ")}. Refurbished offers are not supported here`);
}

/** Prijs per stuk inclusief btw: 1 tot 9999 euro, hooguit op de cent. */
export function priceOf(ctx: any, value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim().replace(",", "."));
  if (!given(value) || !Number.isFinite(n) || n < 1 || n > 9999 || Math.abs(Math.round(n * 100) - n * 100) > 1e-6) {
    ctx.fail("invalid_input", "unit_price must be the price per piece including VAT in euro, from 1 to 9999 with at most two decimals, e.g. 89.95");
  }
  return Math.round(n * 100) / 100;
}

/** Voorraad: een heel getal van 0 tot 999. */
export function stockOf(ctx: any, value: unknown): number {
  const n = Number(value);
  if (!given(value) || !Number.isInteger(n) || n < 0 || n > 999) ctx.fail("invalid_input", "stock_amount must be a whole number from 0 to 999");
  return n;
}

export function economicOperatorOf(ctx: any, value: unknown): string {
  const s = String(value ?? "").trim();
  if (!UUIDISH.test(s)) ctx.fail("invalid_input", "economic_operator_id must be the id of an economic operator, see list_economic_operators");
  return s;
}

export function referenceOf(ctx: any, value: unknown): string {
  const s = String(value ?? "").trim();
  if (!s || s.length > 100) ctx.fail("invalid_input", "reference must be 1 to 100 characters");
  return s;
}

/** countries: NL, BE of beide (lijst of "NL,BE"). */
export function countriesOf(ctx: any, value: unknown): Row[] {
  const list = (Array.isArray(value) ? value : String(value).split(",")).map((c) => String(c).trim().toUpperCase()).filter(Boolean);
  const unique = [...new Set(list)];
  if (!unique.length || unique.some((c) => c !== "NL" && c !== "BE")) ctx.fail("invalid_input", "countries must be NL, BE or both");
  return unique.map((countryCode) => ({ countryCode }));
}

function dayOf(ctx: any, value: unknown, name: string): number {
  const n = Number(value);
  if (!Number.isInteger(n)) ctx.fail("invalid_input", `${name} must be a whole number of days`);
  return n;
}

/**
 * De levertijd als fulfilment van bol (FBR), of undefined als er niets over is gegeven.
 * Precies één van: min_days + max_days (met ultimate_order_time bij 0-1), of profile_id.
 */
export function fulfilmentOf(ctx: any, args: Row): Row | undefined {
  if (!hasDelivery(args)) return undefined;
  const byDays = given(args.min_days) || given(args.max_days) || given(args.ultimate_order_time);
  if (byDays && given(args.profile_id)) {
    ctx.fail("invalid_input", "Give either min_days and max_days (a bol delivery promise) or profile_id (your own delivery profile), not both");
  }
  if (given(args.profile_id)) {
    const id = String(args.profile_id).trim();
    if (!UUIDISH.test(id)) ctx.fail("invalid_input", "profile_id must be the id of a delivery profile, see list_delivery_profiles");
    return { method: "FBR", schedule: "MY_DELIVERY_PROMISE", profileId: id };
  }
  if (!given(args.min_days) || !given(args.max_days)) ctx.fail("invalid_input", `Give both min_days and max_days. bol allows only these combinations: ${CHOICES}`);
  const min = dayOf(ctx, args.min_days, "min_days");
  const max = dayOf(ctx, args.max_days, "max_days");
  if (!DELIVERY.some(([a, b]) => a === min && b === max)) {
    ctx.fail("invalid_input", `bol does not allow a delivery promise of ${min} to ${max} days. Allowed (min_days-max_days): ${CHOICES}; or use profile_id for your own delivery profile`);
  }
  const promise: Row = { minimumDaysToCustomer: min, maximumDaysToCustomer: max };
  if (min === 0 && max === 1) {
    const t = String(args.ultimate_order_time ?? "").trim();
    if (!HOUR.test(t)) {
      ctx.fail("invalid_input", "Delivery within 24 hours (min_days 0, max_days 1) also needs ultimate_order_time: the last order time for next-day delivery, a whole hour from 12:00 to 23:00, e.g. 12:00 or 23:00");
    }
    promise.ultimateOrderTime = t;
  } else if (given(args.ultimate_order_time)) {
    ctx.fail("invalid_input", "ultimate_order_time only applies to delivery within 24 hours (min_days 0, max_days 1)");
  }
  return { method: "FBR", schedule: "BOL_DELIVERY_PROMISE", deliveryPromise: promise };
}

/** De levertijd compact terug, met de namen van de invoer. */
export function shapeFulfilment(f: Row): Row {
  if (f.schedule === "MY_DELIVERY_PROMISE") return { schedule: f.schedule, profile_id: f.profileId };
  const p: Row = f.deliveryPromise ?? {};
  return { schedule: f.schedule, min_days: p.minimumDaysToCustomer, max_days: p.maximumDaysToCustomer, ultimate_order_time: p.ultimateOrderTime ?? null };
}
