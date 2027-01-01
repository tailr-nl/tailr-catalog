import { delivery } from "./delivery";

type Row = Record<string, any>;

/** MyParcel does not document its maximum. This limit keeps a PDF with all labels within the response size. */
export const MAX_COLLI = 10;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const UNCERTAIN = "Creation could not be verified. Do not retry. Check the reference_identifier of this call in MyParcel first.";

/**
 * Why MyParcel refused, as error codes and field names only, such as "3501 recipient.phone".
 * The explanation in words can repeat what was sent, so it is left out.
 */
function reason(data: any): string {
  const found: string[] = [];
  const add = (code: unknown, detail: any) => {
    if (!/^\d{1,5}$/.test(String(code))) return;
    const fields = (Array.isArray(detail?.fields) ? detail.fields : [])
      .map((f: unknown) => String(f).replace(/^data\.shipments\[\d+\]\.?/, ""))
      .filter((f: string) => /^[a-z_]+(\[\d+\])?(\.[a-z_]+(\[\d+\])?){0,4}$/.test(f) && f.length <= 80);
    found.push([String(code), ...fields.slice(0, 5)].join(" "));
  };
  for (const row of Array.isArray(data?.errors) ? data.errors.slice(0, 5) : []) {
    if (!row || typeof row !== "object") continue;
    if (row.code !== undefined) add(row.code, row);
    else for (const [code, detail] of Object.entries(row)) if (detail && typeof detail === "object") add(code, detail);
  }
  return found.length ? ` (${found.slice(0, 5).join("; ")})` : "";
}

export async function request(ctx: any, req: Row) {
  try {
    const res = await ctx.request(req);
    if (res.status !== 200 || res.data?.errors?.length || res.data?.error) throw new Error("Unverified response");
    return res;
  } catch (e: any) {
    // Never echo upstream messages, addresses, binary data or payment instructions.
    const status = e?.status;
    if (status === 401 || status === 403) ctx.fail("source_auth_failed", "MyParcel refused access.");
    if (status === 402) ctx.fail("conflict", "Payment is required in MyParcel. No payment was attempted.");
    if (req.method === "POST" && ![400, 409, 422].includes(status)) ctx.fail("conflict", UNCERTAIN);
    if (status === 404) ctx.fail("not_found", "MyParcel could not find this resource.");
    if (status === 429) ctx.fail("rate_limited", "MyParcel rate limit reached. Do not repeat automatically.");
    if (status === 400 || status === 422) ctx.fail("invalid_input", `MyParcel rejected the shipment details.${reason(e?.data)}`);
    if (status === 409) ctx.fail("conflict", "Check the shipment in MyParcel before continuing.");
    ctx.fail("upstream_error", "Unable to retrieve the requested MyParcel data.");
  }
}

function positive(ctx: any, value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) ctx.fail("invalid_input", "Expected a positive whole number.");
  return Number(value);
}

export const barcode = (row: Row): string | null =>
  typeof row.barcode === "string" && /^[A-Za-z0-9-]{1,80}$/.test(row.barcode) ? row.barcode : null;

export function carrierOf(ctx: any, row: Row) {
  if (row.carrier_id != null && row.carrier != null && row.carrier_id !== row.carrier) {
    ctx.fail("conflict", "Ambiguous carrier. Check the shipment in MyParcel.");
  }
  return row.carrier_id ?? row.carrier;
}

/** The requested shipment as MyParcel returns it. Contains personal data: only pass on chosen fields. */
export async function shipmentRow(ctx: any, value: unknown, expectedReference?: string): Promise<Row> {
  const id = positive(ctx, value);
  const response = await request(ctx, { method: "GET", path: `/shipments/${id}` });
  const data = response?.data?.data;
  const rows = data?.shipments ?? data?.search_results?.shipments;
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.id !== id) {
    ctx.fail("upstream_error", "Expected exactly the requested shipment.");
  }
  const row = rows[0];
  if (expectedReference !== undefined && (row.reference_identifier !== expectedReference ||
      !["NL", "BE"].includes(row.recipient?.cc))) {
    ctx.fail("conflict", "Check the shipment reference and destination in MyParcel.");
  }
  const carrier = carrierOf(ctx, row);
  if (![carrier, row.status, row.options?.package_type].every(Number.isSafeInteger)) {
    ctx.fail("upstream_error", "Incomplete shipment status or type.");
  }
  return row;
}

export async function shipment(ctx: any, value: unknown, expectedReference?: string) {
  const row = await shipmentRow(ctx, value, expectedReference);
  return {
    shipment_id: row.id as number, status: row.status, carrier_id: carrierOf(ctx, row), package_type: row.options.package_type,
    barcode: barcode(row),
    multi_collo: row.multi_collo_main_shipment_id != null || (row.secondary_shipments != null &&
      (!Array.isArray(row.secondary_shipments) || row.secondary_shipments.length > 0)),
  };
}

function address(ctx: any, raw: Row, pickup: boolean, pallet: boolean) {
  const fields = ["cc", "postal_code", "city", "street", "number", "company", "phone", "email"];
  const required = pickup ? [...fields, "first_name", "last_name"] : [...fields.slice(0, 5), "person", ...(pallet ? ["phone"] : [])];
  const allowed = pickup ? required : [...fields, "person", "number_suffix"];
  if (!raw || typeof raw !== "object" || Object.keys(raw).some(k => !allowed.includes(k))) {
    ctx.fail("invalid_input", "Check address fields.");
  }
  const clean: Row = {};
  for (const k of allowed) {
    const v = raw[k];
    if (v == null && !required.includes(k)) continue;
    if (typeof v !== "string" || !v.trim() || v.length > 100 || /[\r\n]/.test(v)) ctx.fail("invalid_input", "Missing or invalid address field.");
    clean[k] = v.trim();
  }
  if (clean.cc !== "NL" && (pickup || clean.cc !== "BE")) ctx.fail("invalid_input", "Use an NL pickup address and an NL or BE recipient.");
  if (!pickup && clean.person.length > 40) ctx.fail("invalid_input", "Recipient name exceeds 40 characters.");
  if (clean.email && !EMAIL.test(clean.email)) ctx.fail("invalid_input", "Check the email address.");
  return clean;
}

export function reference(ctx: any, args: Row): string {
  const ref = args.reference_identifier;
  if (typeof ref !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(ref)) ctx.fail("invalid_input", "Use a unique opaque shipment reference.");
  return ref;
}

/** Stops unless MyParcel clearly has no shipment with this reference. */
async function unused(ctx: any, ref: string) {
  const lookup = await request(ctx, { method: "GET", path: "/shipments", query: { reference_identifier: ref } });
  const result = lookup?.data?.data;
  if (result?.search_results !== undefined || !Array.isArray(result?.shipments) || result.results !== 0 || result.shipments.length !== 0) {
    ctx.fail("conflict", "A shipment exists or its absence could not be verified. Check the reference in MyParcel.");
  }
}

/** One weight per package; the first one belongs to the main shipment. */
function weights(ctx: any, value: unknown): number[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_COLLI) ctx.fail("invalid_input", `Give weights_g for 2 to ${MAX_COLLI} packages.`);
  return (value as unknown[]).map(w => positive(ctx, w));
}

export async function create(ctx: any, args: Row, pallet: boolean, multi = false) {
  const ref = reference(ctx, args);
  const [weight, ...secondary] = multi ? weights(ctx, args.weights_g) : [positive(ctx, args.weight_g)];
  const physical: Row = { weight };
  const draft: Row = {
    reference_identifier: ref, carrier: pallet ? 3 : 1, options: { package_type: pallet ? 5 : 1 },
    recipient: address(ctx, args.recipient, false, pallet), physical_properties: physical,
  };
  if (pallet) {
    draft.collection_contact = address(ctx, args.collection_contact, true, true);
    if (args.label_description != null) {
      const text = args.label_description;
      if (typeof text !== "string" || !text.trim() || text.length > 45 || /[\r\n]/.test(text)) ctx.fail("invalid_input", "Use a label description of 1 to 45 characters.");
      draft.options.label_description = text.trim();
    }
    for (const name of ["length", "width", "height"]) physical[name] = positive(ctx, args[name + "_cm"]);
  } else {
    const chosen = delivery(ctx, args, draft.recipient.cc, multi);
    Object.assign(draft.options, chosen.options);
    if (chosen.pickup) draft.pickup = chosen.pickup;
  }
  // Everything else, including the options, is inherited from the main shipment
  if (multi) draft.secondary_shipments = secondary.map(w => ({ physical_properties: { weight: w } }));
  await unused(ctx, ref);
  const response = await request(ctx, { method: "POST", path: "/shipments",
    headers: { "content-type": "application/vnd.shipment+json;charset=utf-8;version=1.1" },
    body: { data: { shipments: [draft] } } });
  const ids = response?.data?.data?.ids;
  if (!Array.isArray(ids) || ids.length !== 1 || ids[0]?.reference_identifier !== ref ||
      !Number.isSafeInteger(ids[0]?.id) || ids[0].id < 1) ctx.fail("conflict", UNCERTAIN);
  return { shipment_id: ids[0].id, reference_identifier: ref, ...(multi ? { colli: secondary.length + 1 } : {}) };
}

/**
 * A return for a shipment that was sent earlier (application/vnd.return_shipment+json).
 * MyParcel emails the customer unless send_return_mail is 0, so the choice is always sent along.
 */
export async function createReturn(ctx: any, args: Row) {
  if (args.confirm_costs !== true) ctx.fail("invalid_input", "Confirm the shipment costs explicitly.");
  if (typeof args.send_email !== "boolean") ctx.fail("invalid_input", "Choose with send_email whether MyParcel emails the customer.");
  const ref = reference(ctx, args);
  const original = reference(ctx, { reference_identifier: args.original_reference_identifier });
  if (ref === original) ctx.fail("invalid_input", "Give the return its own reference.");
  const name = typeof args.name === "string" ? args.name.trim() : "";
  const email = typeof args.email === "string" ? args.email.trim() : "";
  if (!name || name.length > 40 || /[\r\n]/.test(name)) ctx.fail("invalid_input", "Check the customer name (at most 40 characters).");
  if (email.length > 100 || !EMAIL.test(email)) ctx.fail("invalid_input", "Check the email address.");

  const parent = await shipment(ctx, args.shipment_id, original);
  // MyParcel refuses a return for a concept (status 1, or 30 when inactive)
  if (parent.carrier_id !== 1 || parent.package_type !== 1 || parent.multi_collo || [1, 30].includes(parent.status)) {
    ctx.fail("conflict", "Only a single registered PostNL package can have a return.");
  }
  await unused(ctx, ref);
  const response = await request(ctx, { method: "POST", path: "/shipments", query: { send_return_mail: args.send_email ? 1 : 0 },
    headers: { "content-type": "application/vnd.return_shipment+json;charset=utf-8" },
    body: { data: { return_shipments: [{ parent: parent.shipment_id, reference_identifier: ref, carrier: 1, name, email, options: { package_type: 1 } }] } } });
  const ids = response?.data?.data?.ids;
  // The documented answer to a return has an empty reference, so report whether MyParcel confirmed ours.
  if (!Array.isArray(ids) || ids.length !== 1 || !Number.isSafeInteger(ids[0]?.id) || ids[0].id < 1 ||
      ids[0].id === parent.shipment_id || (ids[0].reference_identifier != null && ids[0].reference_identifier !== ref)) ctx.fail("conflict", UNCERTAIN);
  return { shipment_id: ids[0].id, reference_identifier: ref, reference_confirmed: ids[0].reference_identifier === ref,
    original_shipment_id: parent.shipment_id, email_requested: args.send_email };
}
