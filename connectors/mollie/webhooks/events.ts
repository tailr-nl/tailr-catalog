import { defineWebhook } from "@tailr/connector";
import type { WebhookDefinition } from "@tailr/core";
import { isRow, publicFields, safeText } from "./lib/fields";

/**
 * De nieuwe webhooks van Mollie (https://docs.mollie.com/reference/webhooks-new): een ondertekend
 * bericht met de soort, het id van het object en meestal het object zelf in _embedded.entity.
 *
 * Tailr Core heeft de handtekening al gecontroleerd, dus de inhoud klopt en er is geen verzoek nodig.
 * Bij een "simple payload" ontbreekt het object; dan bevat de gebeurtenis alleen de id's en de tijd.
 */

/** Gelijk aan "events" van deze webhook in connector.json. Andere soorten vallen weg. */
const EVENTS = new Set([
  "payment.paid", "payment.authorized", "payment.pending", "payment.failed", "payment.canceled", "payment.expired",
  "refund.queued", "refund.pending", "refund.processing", "refund.refunded", "refund.failed", "refund.canceled",
  "chargeback.received", "chargeback.reversed",
  "capture.succeeded", "capture.failed",
  "payment-link.paid",
  "payout.initiated", "payout.processing-at-bank", "payout.completed", "payout.canceled", "payout.failed",
  "sales-invoice.created", "sales-invoice.issued", "sales-invoice.canceled", "sales-invoice.paid",
  "sales-invoice.e-invoice-issued", "sales-invoice.e-invoice-failed",
]);

export default defineWebhook({
  async handle(message) {
    // Bij verify "hmac" altijd waar; zonder handtekening is de inhoud niet te vertrouwen
    if (!message.verified || !isRow(message.body)) return null;
    const { type, _embedded } = message.body;
    const id = safeText(message.body.entityId);
    if (typeof type !== "string" || !EVENTS.has(type) || !id) return null;

    const entity = isRow(_embedded) && isRow(_embedded.entity) && _embedded.entity.id === id ? _embedded.entity : undefined;
    return {
      type,
      id,
      data: {
        id,
        eventId: safeText(message.body.id) ?? null,
        occurredAt: safeText(message.body.createdAt) ?? null,
        ...(entity ? publicFields(entity) : {}),
      },
      clearCache: true,
    };
  },
} satisfies WebhookDefinition);
