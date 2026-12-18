import assert from "node:assert/strict";
import purchase from "../connectors/ga4-purchase/tools/purchase.ts";
import {makeCtx, fails} from "./mock.mts";

const {ctx, requests}=makeCtx({vars:{MEASUREMENT_ID:"G-TEST12345"},routes:{"POST /mp/collect":{}}});
const order={stream:"G-TEST12345",client:"123.456",consent:true,number:42,time:ctx.now,
  tax:2100,shipping:1000,value:9000,items:[{id:123,count:2,cents:9000,naam:"PRIVE"}],email:"PRIVE"};
for(const bad of [{stream:"G-ANDERS123"},{consent:false},{client:"PRIVE"},{value:9001},
  {time:ctx.now-72*3600000},{items:[]},{items:[{id:"PRIVE",cents:9000,count:1}]}]){
  await fails(purchase({order:{...order,...bad}},ctx),"invalid_input");
}
assert.equal(requests.length,0);
assert.deepEqual(await purchase({order},ctx),{accepted:true,transaction_id:"42"});
assert.equal(requests.length,1);
assert.ok(!JSON.stringify(requests).includes("PRIVE"));
assert.deepEqual(requests[0].body.events,[{name:"purchase",params:{transaction_id:"42",currency:"EUR",
  tax:21,shipping:10,value:90,items:[{item_id:"gla_123",quantity:2,price:45}]}}]);
