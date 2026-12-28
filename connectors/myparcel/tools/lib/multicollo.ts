import { label } from "./label";
import { MAX_COLLI, barcode, carrierOf, reference, shipmentRow } from "./myparcel";

type Row = Record<string, any>;

const collo = (row: Row) => ({ shipment_id: row.id, status: row.status, barcode: barcode(row) });

/** Een zending met meer colli opvragen via het nummer van de hoofdzending. Alleen PostNL-pakketten. */
export async function multicollo(ctx: any, args: Row, ref?: string) {
  const row = await shipmentRow(ctx, args.shipment_id, ref);
  const others = row.secondary_shipments;
  // De hoofdzending verwijst in de documentatie naar zichzelf of naar niets
  if (!Array.isArray(others) || !others.length || (row.multi_collo_main_shipment_id != null && row.multi_collo_main_shipment_id !== row.id)) {
    ctx.fail("conflict", "This is not the main shipment of a shipment with several packages.");
  }
  const all: Row[] = [row, ...others];
  if (others.some((s: Row | null) => !Number.isSafeInteger(s?.id) || s!.id < 1 || s!.multi_collo_main_shipment_id !== row.id || !Number.isSafeInteger(s!.status)) ||
      new Set(all.map(s => s.id)).size !== all.length) ctx.fail("upstream_error", "Incomplete details of the packages in this shipment.");
  if (all.some(s => carrierOf(ctx, s) !== 1 || s.options?.package_type !== 1)) ctx.fail("conflict", "Only PostNL packages are supported.");
  return { shipment_id: row.id as number, count: all.length, colli: all.map(collo) };
}

function expected(ctx: any, args: Row): number {
  if (!Number.isInteger(args.colli) || args.colli < 2 || args.colli > MAX_COLLI) ctx.fail("invalid_input", `colli must be the number of packages, from 2 to ${MAX_COLLI}.`);
  return args.colli;
}

function counted(ctx: any, found: number, wanted: number) {
  if (found !== wanted) ctx.fail("conflict", "The number of packages in MyParcel differs from colli. Check the shipment in MyParcel.");
}

const withColli = (pdf: Row, shipment: Row) => ({ ...pdf, colli_shipment_ids: shipment.colli.map((c: Row) => c.shipment_id) });

/** Registreert alle colli tegelijk en kan kosten geven. Nooit gebruiken voor een herdruk. */
export async function bookMulticollo(ctx: any, args: Row) {
  if (args.confirm_costs !== true) ctx.fail("invalid_input", "Confirm the shipment costs explicitly.");
  const ref = reference(ctx, args);
  const wanted = expected(ctx, args);
  const shipment = await multicollo(ctx, args, ref);
  counted(ctx, shipment.count, wanted);
  if (shipment.colli.some(c => c.status !== 1)) ctx.fail("conflict", "Only a draft can be booked. Do not book a registered shipment again.");
  try {
    return withColli(await label(ctx, shipment.shipment_id, { format: "A6" }), shipment);
  } catch {
    // Ook een onbruikbaar of te groot antwoord kan op een geslaagde boeking volgen
    ctx.fail("conflict", "Booking or PDF could not be verified. Do not retry. Check the shipment and payment status in MyParcel.");
  }
}

/** De labels van een al geregistreerde zending opnieuw ophalen. */
export async function multicolloLabels(ctx: any, args: Row) {
  const wanted = expected(ctx, args);
  const shipment = await multicollo(ctx, args);
  counted(ctx, shipment.count, wanted);
  if (shipment.colli.some(c => ![2, 7].includes(c.status) || !c.barcode)) {
    ctx.fail("conflict", "Only registered or delivered packages with a barcode can be retrieved. Use the saved PDF for reprints.");
  }
  if (args.expected_barcode !== shipment.colli[0].barcode) ctx.fail("conflict", "Check the barcode of the main shipment before retrieving these labels.");
  return withColli(await label(ctx, shipment.shipment_id, { format: "A6" }), shipment);
}
