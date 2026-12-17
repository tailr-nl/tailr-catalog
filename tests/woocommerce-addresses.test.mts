import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../connectors/woocommerce/connector.json", import.meta.url), "utf8"));
const tool = manifest.tools.find((t: any) => t.name === "get_order_addresses");
assert.equal(tool.audience, "api");
assert.equal(tool.level, "read");
assert.equal(tool.method, "GET");
assert.equal(tool.path, "/orders/{id}");
assert.equal(tool.params.id.required, true);
assert.deepEqual(tool.privacy.lookup, ["id"]);
const fields: Record<string, string> = { id: "id", email: "billing.email" };
for (const kind of ["billing", "shipping"]) {
  for (const key of ["first_name", "last_name", "company", "address_1", "address_2", "postcode", "city", "country", "phone"]) {
    fields[kind + "_" + key] = kind + "." + key;
  }
}
assert.deepEqual(tool.transform.select, fields);
assert.equal(tool.transform.onError, "fail");
for (const key of Object.keys(fields)) if (key !== "id") assert.equal(tool.privacy.sensitivity[key], "personal");
