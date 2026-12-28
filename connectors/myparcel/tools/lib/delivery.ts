type Row = Record<string, any>;

/** Bezorgtypen die de documentatie voor PostNL beschrijft. De overige (5 tot en met 8) ondersteunen we niet. */
const TYPES: Record<string, number> = { morning: 1, standard: 2, evening: 3, pickup: 4 };
/** Alleen bedragen die de documentatie met naam noemt, in hele euro's. */
const INSURED: Record<string, number[]> = { NL: [100, 250, 500, 5000], BE: [50, 500] };
const PICKUP_REQUIRED = ["location_name", "street", "number", "postal_code", "city", "cc", "location_code"];
const PICKUP_OPTIONAL = ["number_suffix", "retail_network_id"];

/** Een kalenderdag (YYYY-MM-DD) vanaf vandaag. */
export function isDay(ctx: any, day: unknown): day is string {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= ctx.today &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

function pickupLocation(ctx: any, raw: any, cc: string) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || Object.keys(raw).some(k => !PICKUP_REQUIRED.includes(k) && !PICKUP_OPTIONAL.includes(k))) {
    ctx.fail("invalid_input", "Choose a pickup_location from pickup_locations.");
  }
  const clean: Row = {};
  for (const k of [...PICKUP_REQUIRED, ...PICKUP_OPTIONAL]) {
    const v = raw[k];
    if (v == null && PICKUP_OPTIONAL.includes(k)) continue;
    if (typeof v !== "string" || !v.trim() || v.length > 100 || /[\r\n]/.test(v)) ctx.fail("invalid_input", "Missing or invalid pickup location field.");
    clean[k] = v.trim();
  }
  if (clean.cc !== cc) ctx.fail("invalid_input", "The pickup location must be in the country of the recipient.");
  // Het voorbeeld voor België in de documentatie heeft dit nummer altijd; dat voor Nederland niet.
  if (cc === "BE" && !clean.retail_network_id) ctx.fail("invalid_input", "A pickup location in Belgium needs its retail_network_id.");
  return clean;
}

/**
 * De gekozen bezorging voor een PostNL-pakket: extra velden voor options, en het ophaalpunt.
 * Zonder keuze blijft alles leeg. Een combinatie die de documentatie uitsluit of niet duidelijk
 * beschrijft, weigeren we vóór het verzoek.
 */
export function delivery(ctx: any, args: Row, cc: string, multi: boolean): { options: Row; pickup?: Row } {
  const refuse = (message: string): never => ctx.fail("invalid_input", message);
  const options: Row = {};
  const { delivery_type: type, delivery_date: date, pickup_location: location, insurance_eur: insurance } = args;
  const pickup = type === "pickup";

  if ((type == null) !== (date == null)) refuse("Give delivery_type and delivery_date together.");
  if ((location != null) !== pickup) refuse("Give pickup_location only, and always, with delivery_type pickup.");
  if (type != null) {
    if (typeof type !== "string" || !Object.keys(TYPES).includes(type)) refuse("delivery_type must be morning, standard, evening or pickup.");
    if (!isDay(ctx, date)) refuse("Choose a valid delivery_date (YYYY-MM-DD) from today onward.");
    if (cc !== "NL" && !pickup) refuse("For a recipient in Belgium only delivery_type pickup is supported.");
    if (cc !== "NL" && multi) refuse("Several packages to a pickup location in Belgium are not supported.");
    options.delivery_type = TYPES[type];
    options.delivery_date = `${date} 00:00:00`;
  }

  for (const name of ["signature", "only_recipient"]) {
    if (args[name] == null) continue;
    if (typeof args[name] !== "boolean") refuse(`${name} must be true or false.`);
    if (cc !== "NL") refuse(`${name} is not available for a recipient in Belgium.`);
    options[name] = args[name] ? 1 : 0;
  }
  if (pickup && options.only_recipient) refuse("only_recipient is not available for a pickup location.");
  if (pickup && cc === "NL" && !options.signature) refuse("A pickup location in the Netherlands requires signature: true.");
  if ((type === "morning" || type === "evening") && !options.only_recipient) refuse("Morning and evening delivery require only_recipient: true.");

  if (insurance != null) {
    if (multi) refuse("Insurance is not supported for several packages in one shipment.");
    if (!INSURED[cc].includes(insurance)) refuse(`insurance_eur must be one of ${INSURED[cc].join(", ")} for this country.`);
    if (cc === "NL" && !(options.signature && (pickup || options.only_recipient))) {
      refuse("Insurance in the Netherlands requires signature: true and, except for a pickup location, only_recipient: true.");
    }
    options.insurance = { amount: insurance * 100, currency: "EUR" };
  }
  return { options, ...(pickup ? { pickup: pickupLocation(ctx, location, cc) } : {}) };
}
