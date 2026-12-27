import { V10, send, type Row } from "./lib/bol";
import { trackOf, transporterOf } from "./lib/transport";

const TRANSPORT_ID = /^[0-9A-Za-z-]{1,64}$/;

/**
 * Track-and-trace toevoegen aan een zending die al gemeld is (Retailer API v10,
 * PUT /retailer/transports/{transport-id}). bol bedoelt dit alleen voor een zending zonder code en
 * raadt af om er een code of vervoerder mee te vervangen. bol verwerkt het later: het antwoord is een
 * process_status_id, geen bewijs dat het gelukt is.
 */
export default async function addTrackAndTrace(args: Row, ctx: any) {
  const id = String(args.transport_id ?? "").trim();
  if (!TRANSPORT_ID.test(id)) ctx.fail("invalid_input", "transport_id must be the transportId from list_shipments or get_shipment");
  const trackAndTrace = trackOf(ctx, args.track_and_trace);
  if (!trackAndTrace) ctx.fail("invalid_input", "track_and_trace is required: the bare tracking code, not a link");
  const body: Row = { trackAndTrace };
  if (String(args.transporter_code ?? "").trim()) body.transporterCode = transporterOf(ctx, args.transporter_code);

  const res = await send(ctx, "PUT", `/retailer/transports/${id}`, body, "bol reports a conflict for this transport", V10);
  return {
    accepted: true,
    process_status_id: res.data.processStatusId ?? null,
    status: res.data.status ?? null,
    error: res.data.errorMessage ?? null,
  };
}
