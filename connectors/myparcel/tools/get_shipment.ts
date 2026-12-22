import { shipment } from "./lib/myparcel";

export default async function getShipment(args: any, ctx: any) {
  return shipment(ctx, args.shipment_id);
}
