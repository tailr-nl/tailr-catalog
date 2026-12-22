import { reference, request, shipment } from "./myparcel";

export async function label(ctx: any, id: number, query: Record<string, string>) {
  const pdf = await request(ctx, { method: "GET", path: `/shipment_labels/${id}`,
    headers: { accept: "application/pdf" }, query, responseType: "base64" });
  if (!Number.isSafeInteger(pdf?.size) || typeof pdf.data !== "string") ctx.fail("script_error", "Binary responses require an updated Tailr Core.");
  if (pdf.size > 700 * 1024) ctx.fail("response_too_large", "Label exceeds 700 KiB. Check the PDF in MyParcel.");
  const mime = pdf.headers?.["content-type"]?.split(";")[0].trim().toLowerCase();
  if (mime !== "application/pdf" || !pdf.data.startsWith("JVBERi0") || pdf.size < 8 ||
      pdf.data.length !== 4 * Math.ceil(pdf.size / 3) || !/^[a-zA-Z0-9+/]+={0,2}$/.test(pdf.data)) {
    ctx.fail("upstream_error", "MyParcel did not return a PDF label.");
  }
  return { shipment_id: id, content_type: mime, size: pdf.size,
    file_name: `myparcel-${id}.pdf`, file_base64: pdf.data };
}

// This label GET can incur costs. Never use it to reprint a saved label.
export async function book(ctx: any, args: any, pallet: boolean) {
  if (args.confirm_costs !== true) ctx.fail("invalid_input", "Confirm the shipment costs explicitly.");
  const ref = reference(ctx, args);
  const query: Record<string, string> = { format: pallet ? "A4" : "A6" };
  if (pallet) {
    const day = args.collect_date;
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < ctx.today ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
      ctx.fail("invalid_input", "Choose a valid collection date (YYYY-MM-DD) from today onward.");
    }
    query.collect_date = day;
  } else if (args.collect_date !== undefined) {
    ctx.fail("invalid_input", "Collection dates apply only to pallets.");
  }
  const row = await shipment(ctx, args.shipment_id, ref);
  if (row.status !== 1 || row.multi_collo || row.carrier_id !== (pallet ? 3 : 1) || row.package_type !== (pallet ? 5 : 1)) {
    ctx.fail("conflict", "Only a single matching draft can be booked. Do not book a registered shipment again.");
  }
  try {
    return await label(ctx, row.shipment_id, query);
  } catch {
    // Even a malformed or oversized response may follow a successful booking.
    ctx.fail("conflict", "Booking or PDF could not be verified. Do not retry. Check the shipment and payment status in MyParcel.");
  }
}
