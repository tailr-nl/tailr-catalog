import { defineWebhook } from "@tailr/connector";
import type { WebhookContext, WebhookDefinition } from "@tailr/core";
import { amountOf, isRow, publicFields, safeText } from "./lib/fields";

/**
 * De klassieke webhook: het webhookUrl bij een betaling, abonnement of betaallink.
 *
 * Mollie stuurt alleen id=tr_… zonder handtekening (https://docs.mollie.com/reference/webhooks).
 * Het bericht is dus alleen een seintje; de stand komt altijd uit een GET bij Mollie. Het bericht zegt
 * ook niet wat er veranderde: de soort hieronder is de stand van de betaling op dit moment.
 *
 * Een terugbetaling of chargeback verandert de status van de betaling niet (die blijft "paid").
 * Daarom halen we die er bij een betaalde betaling apart bij. Zonder die stap zou een mislukte
 * terugbetaling nog een keer payment.paid geven.
 */

const PAYMENT_ID = /^tr_[A-Za-z0-9]{1,64}$/;
/** open en pending staan er niet bij: daarvoor roept Mollie deze webhook niet aan */
const BY_STATUS: Record<string, string> = {
  paid: "payment.paid",
  authorized: "payment.authorized",
  failed: "payment.failed",
  expired: "payment.expired",
  canceled: "payment.canceled",
};

type Row = Record<string, any>;

async function list(ctx: WebhookContext, id: string, kind: "refunds" | "chargebacks"): Promise<Row[]> {
  const { data } = await ctx.request({ method: "GET", path: `/payments/${id}/${kind}`, query: { limit: 250 } });
  const rows = data?._embedded?.[kind];
  if (!Array.isArray(rows) || !rows.every(isRow)) ctx.fail("source_error", `Mollie returned an unexpected list of ${kind}`);
  return rows;
}

export default defineWebhook({
  async handle(message, ctx) {
    const id = isRow(message.body) ? message.body.id : undefined;
    if (typeof id !== "string" || !PAYMENT_ID.test(id)) return null;

    let payment: Row;
    try {
      payment = (await ctx.request({ method: "GET", path: `/payments/${id}` })).data;
    } catch (e: any) {
      // Een verzonnen id, of een betaling uit de andere modus (test of live) dan het token
      if (e?.code === "not_found" || e?.status === 404) return null;
      throw e;
    }
    if (!isRow(payment) || payment.id !== id || typeof payment.status !== "string") {
      ctx.fail("source_error", "Mollie returned an unexpected payment");
    }
    let type = Object.hasOwn(BY_STATUS, payment.status) ? BY_STATUS[payment.status] : undefined;
    if (!type) return null;

    const paid = payment.status === "paid";
    const refunds = paid ? await list(ctx, id, "refunds") : [];
    const chargebacks = paid ? await list(ctx, id, "chargebacks") : [];
    const refunded = (...statuses: string[]) => refunds.some((r) => statuses.includes(r.status));
    if (chargebacks.some((c) => !c.reversedAt)) type = "payment.charged_back";
    else if (refunded("processing", "refunded")) type = "payment.refunded";
    else if (refunded("failed")) type = "payment.refund_failed";

    return {
      type,
      id,
      data: {
        id,
        ...publicFields(payment),
        refunds: refunds.map((r) => ({
          id: safeText(r.id) ?? null, status: safeText(r.status) ?? null, amount: amountOf(r.amount) ?? null, createdAt: safeText(r.createdAt) ?? null,
        })),
        chargebacks: chargebacks.map((c) => ({
          id: safeText(c.id) ?? null, amount: amountOf(c.amount) ?? null, createdAt: safeText(c.createdAt) ?? null, reversedAt: safeText(c.reversedAt) ?? null,
        })),
      },
      // Een betaling telt ook mee in lijsten, saldo en uitbetalingen die Tailr Core kort bewaart
      clearCache: true,
    };
  },
} satisfies WebhookDefinition);
