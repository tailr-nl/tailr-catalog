import assert from "node:assert/strict";
import { fails, makeCtx } from "./mock.mts";

const tools = new URL("../connectors/woocommerce/tools/", import.meta.url).href;
const getMatrix = (await import(tools + "get_store_shipping_matrix.ts")).default;
const setMatrix = (await import(tools + "set_store_shipping_matrix.ts")).default;

const verification = { canActivate: false, issues: ["VAT"] };
const configuration = { revision: 3, oss: false, countries: { NL: {} }, classes: {}, rates: {} };
const status = { staged: null, active: null, verification };
const read = makeCtx({ routes: { "GET /kph/landentarieven": status } });
assert.deepEqual(await getMatrix({}, read.ctx), status);

const write = makeCtx({
  routes: {
    "POST /kph/landentarieven": (req: any) => {
      assert.deepEqual(req.body, { command: "stage", configuration });
      return { ...status, staged: configuration };
    },
  },
});
await fails(setMatrix({ command: "stage" }, write.ctx), "invalid_input");
assert.equal(write.requests.length, 0);
assert.deepEqual(await setMatrix({ command: "stage", configuration }, write.ctx), { ...status, staged: configuration });

const mismatch = makeCtx({ routes: { "POST /kph/landentarieven": { ...status, staged: { revision: 2 } } } });
await fails(setMatrix({ command: "stage", configuration }, mismatch.ctx), "source_error");

const down = makeCtx({
  routes: {
    "POST /kph/landentarieven": (req: any) => {
      assert.deepEqual(req.body, { command: "deactivate", expectedActiveRevision: 3 });
      return status;
    },
  },
});
assert.deepEqual(await setMatrix({ command: "deactivate", expectedActiveRevision: 3 }, down.ctx), status);
