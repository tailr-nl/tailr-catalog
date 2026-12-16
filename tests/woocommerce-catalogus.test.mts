import assert from "node:assert/strict";
const ensureClass = (await import(new URL("../connectors/woocommerce/tools/ensure_catalog_shipping_class.ts", import.meta.url).href)).default;
import { prepare, read, update } from "../connectors/woocommerce/tools/lib/catalogus.ts";

const key = "werkplek-" + "0".repeat(32) + "-v12";
const parent = "/products/51/variations";
const requests: any[] = [];
let item: any = null;
const ctx = {
  fail(code: string, message: string): never { throw new Error(`${code}: ${message}`); },
  async request(call: any) {
    requests.push(call);
    if (call.method === "GET" && call.path === parent) return { data: item ? [item] : [] };
    if (call.method === "POST") {
      assert.equal(call.path, parent);
      assert.equal(call.body.status, "draft");
      item = { id: 52, ...call.body };
    } else if (call.method === "PUT") {
      assert.equal(call.path, parent + "/52");
      item = { ...item, ...call.body };
    }
    return { data: item };
  },
};
const first = await prepare({ key, product_id: 51 }, ctx);
assert.equal(first.id, 52);
assert.equal((await prepare({ key, product_id: 51 }, ctx)).id, 52);
assert.equal(requests.filter(r => r.method === "POST").length, 1);
const result = await update({ id: 52, product_id: 51, fields: { regular_price: "230.00", reference_price: "250.00" } }, ctx);
assert.equal(result.reference_price, "250.00");
assert.equal(result.regular_price, "230.00");
assert.equal((await read({ id: 52, product_id: 51 }, ctx)).meta_data, undefined);
await assert.rejects(() => update({ id: 52, product_id: 51, fields: { meta_data: [] } }, ctx), /unsupported/);

let classInWoo: any = null;
let creations = 0;
const shippingCtx = {
  fail: ctx.fail,
  async request(call: any) {
    assert.equal(call.path, "/products/shipping_classes");
    if (call.method === "GET") return { data: classInWoo ? [classInWoo] : [] };
    creations++;
    classInWoo = { id: 33, ...call.body };
    return { data: classInWoo };
  },
};
assert.equal((await ensureClass({ slug: "pallet", name: "Pallet" }, shippingCtx)).id, 33);
assert.equal((await ensureClass({ slug: "pallet", name: "Pallet" }, shippingCtx)).id, 33);
assert.equal(creations, 1);
