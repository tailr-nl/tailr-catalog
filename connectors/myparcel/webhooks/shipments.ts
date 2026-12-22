import { defineWebhook } from "@tailr/connector";
import type { WebhookDefinition } from "@tailr/core";

/**
 * Statuswijziging van een zending (shipment_status_change):
 * { data: { hooks: [{ shipment_id, status, barcode, … }] } }
 * https://developer.myparcel.nl/api-reference/10.webhooks.html
 *
 * MyParcel ondertekent niet. Het bericht is dus alleen een seintje: we gebruiken het zendingsnummer en
 * halen de status zelf op. Barcode, referentie en ordernummer gaan niet mee.
 */

type Row = Record<string, any>;

/** Een zending die MyParcel (nog) niet kent, proberen we kort opnieuw. Daarna valt een verzonnen bericht weg. */
const PATIENCE_MS = 2 * 60 * 1000;

const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

export default defineWebhook({
  async handle(message, ctx) {
    const hooks = (message.body as Row | null)?.data?.hooks;
    // De documentatie toont altijd één wijziging per bericht. Van meer kan Tailr Core er maar één doorgeven.
    const id = Array.isArray(hooks) ? hooks.find((h: Row | null) => positive(h?.shipment_id))?.shipment_id : undefined;
    if (!id) return null;

    let data: Row | undefined;
    try {
      data = (await ctx.request({ method: "GET", path: `/shipments/${id}` })).data?.data;
    } catch (e: any) {
      if (e?.code !== "not_found" && e?.status !== 404) throw e;
    }
    const rows = data?.shipments ?? data?.search_results?.shipments ?? [];
    if (!Array.isArray(rows) || rows.length > 1) ctx.fail("source_error", "MyParcel returned an unexpected answer");
    if (!rows.length) {
      if (new Date(ctx.now).getTime() - Date.parse(message.receivedAt) < PATIENCE_MS) ctx.fail("source_error", "MyParcel does not know this shipment yet");
      return null;
    }
    if (rows[0]?.id !== id || !positive(rows[0].status)) ctx.fail("source_error", "MyParcel returned an unexpected shipment");
    return { type: "shipment.status_changed", id: String(id), data: { shipment_id: id, status: rows[0].status } };
  },
} satisfies WebhookDefinition);
