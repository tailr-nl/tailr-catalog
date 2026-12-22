import { shipment } from "./lib/myparcel";
import { label } from "./lib/label";

export default async function getLabel(args: any, ctx: any) {
  const row = await shipment(ctx, args.shipment_id);
  // A label GET may register drafts, generate multiple labels or trigger collection.
  if (row.carrier_id !== 1 || row.package_type !== 1 || row.multi_collo || ![2, 7].includes(row.status) || !row.barcode) {
    ctx.fail("conflict", "Only one registered or delivered PostNL package with a barcode can be retrieved. Use the saved PDF for reprints.");
  }
  if ((row.status === 7 || args.expected_barcode !== undefined) && args.expected_barcode !== row.barcode) {
    ctx.fail("conflict", "Check the original shipment barcode before retrieving this label.");
  }
  return label(ctx, row.shipment_id, { format: "A6" });
}
