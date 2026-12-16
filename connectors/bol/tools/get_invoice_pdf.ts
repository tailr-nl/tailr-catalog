import { getFile, invoiceIdOf, type Row } from "./lib/bol";

const PDF = "application/vnd.retailer.v10+pdf";
/** Hooguit zoveel bytes: een code-functie geeft hooguit 1 MB terug en base64 is een derde groter. */
const MAX_BYTES = 700 * 1024;

/**
 * Eén factuur van bol als pdf, zoals in het verkoopaccount, voor een app die hem doorstuurt
 * (bijv. naar de scanservice van Exact). Alleen voor apps (audience api): de AI krijgt geen bestand.
 */
export default async function getInvoicePdf(args: Row, ctx: any) {
  const id = invoiceIdOf(ctx, args.invoice_id);
  const f = await getFile(ctx, `/retailer/invoices/${id}`, PDF);
  if (f.size > MAX_BYTES) {
    ctx.fail("response_too_large", `The pdf of invoice ${id} is ${Math.round(f.size / 1024)} kB; this function returns at most ${MAX_BYTES / 1024} kB. Download it in the bol seller account.`);
  }
  if (!f.data.startsWith("JVBER")) {
    ctx.fail("upstream_error", `bol did not return a pdf for invoice ${id} (content type ${f.contentType}).`);
  }
  return { invoice_id: id, file_name: `bol-factuur-${id}.pdf`, content_type: "application/pdf", size: f.size, file_base64: f.data };
}
