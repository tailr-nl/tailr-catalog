/**
 * Welke velden van een object bij Mollie in een gebeurtenis mogen. Een lijst van wat wel mag, zodat
 * een nieuw veld bij Mollie nooit vanzelf mee naar buiten gaat. Dus geen naam, e-mail, adres of
 * rekeningnummer, geen omschrijving of metadata (vrije tekst), en geen enkel adres (webhookUrl,
 * redirectUrl, _links).
 */

type Row = Record<string, any>;
export type Amount = { currency: string; value: string };

/** Id's, statussen en tijdstippen. Zonder / en @ past er geen webadres of e-mailadres in. */
const SAFE = /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,63}$/;
const REFERENCE = /^(?=.*[0-9])[A-Za-z0-9#][A-Za-z0-9#._-]{0,63}$/;
/** Alleen onder deze namen staat in metadata een ordernummer; de rest van metadata is vrije inhoud */
const REFERENCE_KEYS = ["order_id", "orderId", "order_number", "orderNumber", "reference"];

const TEXT_FIELDS = [
  "resource", "mode", "status", "method", "sequenceType",
  "profileId", "customerId", "subscriptionId", "paymentId", "settlementId", "balanceId", "invoiceNumber",
  "createdAt", "authorizedAt", "paidAt", "canceledAt", "expiredAt", "failedAt", "reversedAt",
  "issuedAt", "dueAt", "initiatedAt", "completedAt",
];
const AMOUNT_FIELDS = ["amount", "amountRefunded", "amountRemaining", "amountCaptured", "amountChargedBack", "totalAmount", "amountDue"];

export function isRow(value: unknown): value is Row {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function safeText(value: unknown): string | undefined {
  return typeof value === "string" && SAFE.test(value) ? value : undefined;
}

export function amountOf(value: unknown): Amount | undefined {
  if (!isRow(value) || typeof value.currency !== "string" || typeof value.value !== "string") return undefined;
  if (!/^[A-Z]{3}$/.test(value.currency) || !/^-?[0-9]{1,15}(\.[0-9]{1,10})?$/.test(value.value)) return undefined;
  return { currency: value.currency, value: value.value };
}

/** Het eigen ordernummer uit metadata. Mollie geeft metadata terug zoals het is meegegeven: een object, of JSON als tekst. */
function referenceOf(metadata: unknown): string | undefined {
  let source = metadata;
  if (typeof source === "string") {
    try {
      source = JSON.parse(source);
    } catch {
      return undefined;
    }
  }
  if (!isRow(source)) return undefined;
  for (const key of REFERENCE_KEYS) {
    const value = source[key];
    const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : value;
    if (typeof text === "string" && REFERENCE.test(text)) return text;
  }
  return undefined;
}

/** De toegestane velden van een object. Wat ontbreekt of een onverwachte vorm heeft, blijft weg. */
export function publicFields(entity: Row): Row {
  const out: Row = {};
  for (const key of TEXT_FIELDS) {
    const value = safeText(entity[key]);
    if (value !== undefined) out[key] = value;
  }
  for (const key of AMOUNT_FIELDS) {
    const value = amountOf(entity[key]);
    if (value) out[key] = value;
  }
  const reference = referenceOf(entity.metadata);
  if (reference !== undefined) out.reference = reference;
  return out;
}
