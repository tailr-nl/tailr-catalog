import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeCtx, fails } from "./mock.mts";
import bookPackage from "../connectors/myparcel/tools/book_package.ts";
import bookPallet from "../connectors/myparcel/tools/book_pallet.ts";
import getShipment from "../connectors/myparcel/tools/get_shipment.ts";
import getLabel from "../connectors/myparcel/tools/get_label_a6.ts";
import createPackage from "../connectors/myparcel/tools/create_package.ts";
import createPallet from "../connectors/myparcel/tools/create_pallet.ts";

const manifest = JSON.parse(readFileSync(new URL("../connectors/myparcel/connector.json", import.meta.url), "utf8"));
assert.equal(manifest.limits.retries, 0);
assert.equal(manifest.limits.cacheTtlSeconds, 0);
assert.equal(manifest.limits.concurrency, 1);
assert.deepEqual(manifest.auth, { type: "bearer", token: "{{API_KEY}}", encoding: "base64" });
assert.equal(manifest.vars.length, 1);
assert.ok(manifest.vars.every((v: any) => v.secret));
for (const tool of [...manifest.tools, ...manifest.scripts].filter((t: any) => !t.name.endsWith("_subscription") && !t.name.endsWith("_subscriptions"))) {
  assert.equal(tool.audience, "api");
  if (["get_label_a6", "create_package", "create_pallet", "book_package", "book_pallet", "create_return"].includes(tool.name)) {
    assert.equal(tool.level, "write");
    assert.equal(tool.confirmationRequired, "ai");
  } else assert.equal(tool.level, "read");
}
assert.deepEqual(manifest.tools[0].transform.select, {
  shipment_ids: "data.shipments.id", total: "data.results",
});

const address = { cc: "NL", city: "Teststad", postal_code: "0000XX", street: "Teststraat", number: "1" };
const recipient = { ...address, person: "Test", phone: "0000000000" };
const ref = "TEST-001-1";
const parcel = { recipient, reference_identifier: ref, weight_g: 4500 };
const pickup = { ...address, company: "Test", first_name: "Test", last_name: "Test", phone: "0000000000", email: "test@example.invalid" };
const pallet = { ...parcel, recipient: { ...recipient, cc: "BE", postal_code: "0000" }, weight_g: 95000,
  collection_contact: pickup, length_cm: 120, width_cm: 80, height_cm: 185 };
const found = (shipments: any[]) => ({ data: { shipments, results: shipments.length } });
const saved = { data: { ids: [{ id: 42, reference_identifier: ref }] } };
const shipment = { id: 42, status: 2, options: { package_type: 1 }, carrier_id: 1, barcode: "TEST42", recipient };
const id = { shipment_id: 42 };
const byId = "GET /shipments/42";
const label = "GET /shipment_labels/42";

{
  const { ctx, requests, log } = makeCtx({ routes: { [byId]: { data: { shipments: [shipment] } } } });
  assert.deepEqual(await getShipment(id, ctx), { ...id, status: 2, package_type: 1, carrier_id: 1, barcode: "TEST42", multi_collo: false });
  for (const bad of [0, -1, 1.5, "42;43", "../shipments"]) await fails(getShipment({ shipment_id: bad }, ctx), "invalid_input");
  assert.equal(requests.length, 1);
  assert.deepEqual(log, []);
}

for (const [fn, args, expected] of [
  [createPackage, parcel, { carrier: 1, options: { package_type: 1 }, physical_properties: { weight: 4500 } }],
  [createPallet, pallet, { carrier: 3, options: { package_type: 5 }, collection_contact: pickup,
    physical_properties: { weight: 95000, length: 120, width: 80, height: 185 } }],
] as const) {
  let exists = false;
  const { ctx, requests } = makeCtx({ routes: {
    "GET /shipments": () => found(exists ? [shipment] : []),
    "POST /shipments": () => { exists = true; return saved; },
  } });
  assert.deepEqual(await fn(args, ctx), { ...id, reference_identifier: ref });
  assert.deepEqual(requests[0].query, { reference_identifier: ref });
  assert.deepEqual(requests[1].body, { data: { shipments: [{ reference_identifier: ref, recipient: args.recipient, ...expected }] } });
  assert.match((requests[1] as any).headers["content-type"], /vnd\.shipment\+json.*version=1\.1/);
  await fails(fn(args, ctx), "conflict");
  assert.deepEqual(requests.map(r => r.method), ["GET", "POST", "GET"]);
}
{
  const { ctx, requests } = makeCtx({ routes: {} });
  for (const bad of [{ weight_g: 0 }, { length_cm: 1.5 }, { collection_contact: { ...pickup, last_name: "" } },
    { recipient: { ...recipient, phone: "" } }, { recipient: { ...recipient, cc: "US" } },
    { recipient: { ...recipient, collect_date: "2027-01-01" } }, { reference_identifier: " " }]) {
    await fails(createPallet({ ...pallet, ...bad }, ctx), "invalid_input");
  }
  assert.equal(requests.length, 0);
}
for (const lookup of [{}, { data: { shipments: [], results: 1 } }, { data: { shipments: [shipment], results: 0 } },
  { data: { shipments: [], results: 0, search_results: { shipments: [shipment], results: 1 } } }, { data: { search_results: { shipments: [], results: 1 } } }, found([shipment, shipment])]) {
  const { ctx, requests } = makeCtx({ routes: { "GET /shipments": lookup } });
  await fails(createPackage(parcel, ctx), "conflict");
  assert.equal(requests.length, 1);
}
for (const result of [{ ...saved, errors: [{ code: "failed" }] }, { __status: 429 }, { __status: 503, message: "private" }, () => { throw Error("private"); }, {},
  { data: { ids: [{ id: 42, reference_identifier: "OTHER" }] } }]) {
  const { ctx, requests } = makeCtx({ routes: { "GET /shipments": found([]), "POST /shipments": result } });
  await fails(createPackage(parcel, ctx), "conflict", /Do not retry/);
  assert.equal(requests.length, 2);
}

const pdf = { __headers: { "content-type": "application/pdf" }, __base64: Buffer.from("%PDF-1.7\n%fixture\n%%EOF").toString("base64") };
{
  const { ctx, requests } = makeCtx({ routes: { [byId]: found([shipment]), [label]: pdf } });
  const result = await getLabel(id, ctx);
  assert.equal(result.file_base64, pdf.__base64);
  assert.equal(result.file_name, "myparcel-42.pdf");
  assert.deepEqual(requests[1], { method: "GET", path: "/shipment_labels/42", query: { format: "A6" },
    headers: { accept: "application/pdf" }, responseType: "base64" });
}
for (const barcode of [undefined, "OTHER", "TEST42"]) {
  const { ctx, requests } = makeCtx({ routes: { [byId]: found([{ ...shipment, status: 7 }]), [label]: pdf } });
  const result = getLabel({ ...id, expected_barcode: barcode }, ctx);
  if (barcode === shipment.barcode) {
    assert.equal((await result).file_base64, pdf.__base64);
    assert.deepEqual(requests.map(r => [r.method, r.path]), [["GET", "/shipments/42"], ["GET", "/shipment_labels/42"]]);
  } else {
    await fails(result, "conflict");
    assert.equal(requests.length, 1);
  }
}
for (const bad of [{ status: 1 }, { status: 13 }, { barcode: null }, { carrier_id: 3, options: { package_type: 5 } },
  { secondary_shipments: [{}] }, { multi_collo_main_shipment_id: 1 }, { id: 43 }]) {
  const { ctx, requests } = makeCtx({ routes: { [byId]: found([{ ...shipment, ...bad }]) } });
  await fails(getLabel(id, ctx), bad.id ? "upstream_error" : "conflict");
  assert.equal(requests.length, 1);
}
for (const [body, code] of [
  [{ ...pdf, __headers: { "content-type": "text/html" } }, "upstream_error"],
  [{ ...pdf, __base64: Buffer.from("not a pdf").toString("base64") }, "upstream_error"],
  [{ ...pdf, __oldCore: true }, "script_error"],
  [{ ...pdf, __base64: Buffer.alloc(701 * 1024).toString("base64") }, "response_too_large"],
  [{ __status: 402 }, "conflict"], [{ __status: 401 }, "source_auth_failed"], [{ __status: 404 }, "not_found"],
  [{ __status: 429 }, "rate_limited"],
] as const) {
  const { ctx, requests } = makeCtx({ routes: { [byId]: found([shipment]), [label]: body } });
  await fails(getLabel(id, ctx), code);
  assert.equal(requests.length, 2);
}

const approve = { ...id, reference_identifier: ref, confirm_costs: true };
const draft = { ...shipment, reference_identifier: ref, status: 1, barcode: null };
const palletDraft = { ...draft, carrier_id: 3, options: { package_type: 5 } };
const collect_date = "2026-12-17";
for (const [fn, args, candidate, query] of [
  [bookPackage, approve, draft, { format: "A6" }],
  [bookPallet, { ...approve, collect_date }, palletDraft, { format: "A4", collect_date }],
] as const) {
  let booked = false;
  const { ctx, requests, log } = makeCtx({ routes: {
    [byId]: () => found([{ ...candidate, status: booked ? 2 : 1 }]),
    [label]: () => { booked = true; return pdf; },
  } });
  for (const confirm_costs of [undefined, false, 1, "true"]) {
    await fails(fn({ ...args, confirm_costs }, ctx), "invalid_input");
  }
  assert.equal(requests.length, 0);
  assert.equal((await fn(args, ctx)).file_base64, pdf.__base64);
  assert.deepEqual(requests[1], { method: "GET", path: "/shipment_labels/42", query,
    headers: { accept: "application/pdf" }, responseType: "base64" });
  await fails(fn(args, ctx), "conflict");
  assert.deepEqual(requests.map(r => r.path), ["/shipments/42", "/shipment_labels/42", "/shipments/42"]);
  assert.deepEqual(log, []);
  for (const change of [{ reference_identifier: "OTHER" }, { status: 2 }, { secondary_shipments: [{}] },
    { carrier_id: 99 }, { options: { package_type: 6 } }, { recipient: { cc: "US" } }]) {
    const fake = makeCtx({ routes: { [byId]: found([{ ...candidate, ...change }]) } });
    await fails(fn(args, fake.ctx), "conflict");
    assert.equal(fake.requests.length, 1);
  }
  for (const response of [{ __status: 402 }, { __status: 503 }, { __oldCore: true, ...pdf }, { __base64: "" }]) {
    const fake = makeCtx({ routes: { [byId]: found([candidate]), [label]: response } });
    await fails(fn(args, fake.ctx), "conflict", /Do not retry/);
    assert.equal(fake.requests.length, 2);
  }
}
{
  const { ctx, requests } = makeCtx({ routes: {} });
  await fails(bookPackage({ ...approve, collect_date }, ctx), "invalid_input");
  for (const date of [undefined, "2026-12-13", "2027-02-29", "17/12/2026", "2026-12-17T00:00:00Z"]) {
    await fails(bookPallet({ ...approve, collect_date: date }, ctx), "invalid_input");
  }
  assert.equal(requests.length, 0);
}

import palletDates from "../connectors/myparcel/tools/pallet_dates.ts";
{
  const { ctx, requests } = makeCtx({ routes: { "GET /delivery_options": {data:{delivery:[
    {time:[{collect_date:{date:"2030-01-03 00:00:00"}}]}, {time:[]}
  ]}} } });
  const args = { cc:"NL", postal_code:"1234AB", number:"6" };
  assert.deepEqual(await palletDates(args, ctx), { dates:["2030-01-03"] });
  assert.deepEqual(requests, [{method:"GET",path:"/delivery_options",query:{...args,carrier:"cheapcargo"}}]);
}

import createReturn from "../connectors/myparcel/tools/create_return.ts";
{
  const args = { ...id, original_reference_identifier: ref, reference_identifier: "TEST-001-R", name: " Test ", email: "test@example.invalid", send_email: true, confirm_costs: true };
  const sent = { ...shipment, status: 7, reference_identifier: ref };
  const make = (parent: any, answer: any = { data: { ids: [{ id: 43, reference_identifier: null }] } }, existing: any[] = []) =>
    makeCtx({ routes: { [byId]: found([parent]), "GET /shipments": found(existing), "POST /shipments": answer } });

  // De keuze om te mailen gaat altijd mee, want zonder keuze mailt MyParcel de klant
  for (const send_email of [true, false]) {
    const { ctx, requests, log } = make(sent);
    assert.deepEqual(await createReturn({ ...args, send_email }, ctx), { shipment_id: 43, reference_identifier: "TEST-001-R", reference_confirmed: false, original_shipment_id: 42, email_requested: send_email });
    assert.deepEqual(requests.map(r => [r.method, r.path]), [["GET", "/shipments/42"], ["GET", "/shipments"], ["POST", "/shipments"]]);
    assert.deepEqual(requests[1].query, { reference_identifier: "TEST-001-R" });
    assert.deepEqual(requests[2].query, { send_return_mail: send_email ? 1 : 0 });
    assert.match((requests[2] as any).headers["content-type"], /^application\/vnd\.return_shipment\+json/);
    assert.deepEqual(requests[2].body, { data: { return_shipments: [{ parent: 42, reference_identifier: "TEST-001-R", carrier: 1,
      name: "Test", email: "test@example.invalid", options: { package_type: 1 } }] } });
    assert.deepEqual(log, []);
  }
  // Alleen een teruggegeven referentie geldt als bevestigd
  const confirmed = make(sent, { data: { ids: [{ id: 43, reference_identifier: "TEST-001-R" }] } });
  assert.equal((await createReturn(args, confirmed.ctx)).reference_confirmed, true);
  const none = make(sent);
  for (const bad of [{ confirm_costs: undefined }, { confirm_costs: "true" }, { send_email: undefined }, { send_email: 1 }, { email: "" }, { email: "geen adres" },
    { name: " " }, { name: "x".repeat(41) }, { name: "a\nb" }, { reference_identifier: ref }, { reference_identifier: "" }, { original_reference_identifier: undefined }]) {
    await fails(createReturn({ ...args, ...bad }, none.ctx), "invalid_input");
  }
  assert.equal(none.requests.length, 0);
  for (const change of [{ status: 1 }, { status: 30 }, { reference_identifier: "OTHER" }, { carrier_id: 3, options: { package_type: 5 } }, { options: { package_type: 2 } }, { secondary_shipments: [{}] }]) {
    const fake = make({ ...sent, ...change });
    await fails(createReturn(args, fake.ctx), "conflict");
    assert.equal(fake.requests.length, 1);
  }
  const twice = make(sent, undefined, [{ ...shipment, id: 43 }]);
  await fails(createReturn(args, twice.ctx), "conflict");
  assert.equal(twice.requests.length, 2);
  for (const answer of [{ __status: 503, message: "private" }, {}, { data: { ids: [] } }, { data: { ids: [{ id: 42, reference_identifier: null }] } }, { data: { ids: [{ id: 43, reference_identifier: "OTHER" }] } }]) {
    const fake = make(sent, answer);
    await fails(createReturn(args, fake.ctx), "conflict", /Do not retry\. Check the reference_identifier of this call/);
    assert.equal(fake.requests.length, 3);
  }
  await fails(createReturn(args, make(sent, { __status: 422, message: "private" }).ctx), "invalid_input", /^MyParcel rejected the shipment details\.$/);
  // Daarna haalt book_package het label van de retour op, met het nummer en de referentie van de retour
  const label43 = makeCtx({ routes: { "GET /shipments/43": found([{ ...draft, id: 43, reference_identifier: "TEST-001-R" }]), "GET /shipment_labels/43": pdf } });
  assert.equal((await bookPackage({ shipment_id: 43, reference_identifier: "TEST-001-R", confirm_costs: true }, label43.ctx)).shipment_id, 43);
  assert.equal(manifest.scripts.find((t: any) => t.name === "create_return").idempotent, false);
}
