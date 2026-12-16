import assert from "node:assert/strict";
import { fails, makeCtx } from "./mock.mts";

const tools = new URL("../connectors/woocommerce/tools/", import.meta.url).href;
const getLeadTime = (await import(tools + "get_store_lead_time.ts")).default;
const setLeadTime = (await import(tools + "set_store_lead_time.ts")).default;

const read = makeCtx({ routes: { "GET /kph/levertijd": { choice: null, label: "Binnenkort" } } });
assert.deepEqual(await getLeadTime({}, read.ctx), { choice: null, label: "Binnenkort" });

const write = makeCtx({
  routes: {
    "POST /kph/levertijd": (req: any) => {
      assert.deepEqual(req.body, { choice: "4-5w" });
      return { choice: "4-5w", label: "4–5 weken" };
    }
  }
});
await fails(setLeadTime({ choice: "morgen" }, write.ctx), "invalid_input");
assert.equal(write.requests.length, 0);
assert.deepEqual(await setLeadTime({ choice: "4-5w" }, write.ctx), { choice: "4-5w", label: "4–5 weken" });

const mismatch = makeCtx({ routes: { "POST /kph/levertijd": { choice: "2-5d", label: "2–5 werkdagen" } } });
await fails(setLeadTime({ choice: "4-5w" }, mismatch.ctx), "source_error");
