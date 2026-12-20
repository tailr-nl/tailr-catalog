import assert from "node:assert/strict";
import { makeCtx, fails } from "./mock.mts";
const shipping = (await import("../connectors/google-merchant-center/tools/get_shipping_settings.ts")).default;
const ads = (await import("../connectors/google-ads/tools/list_conversion_actions.ts")).default;

const merchant = "GET /accounts/v1/accounts/123/shippingSettings";
const m = makeCtx({vars:{MERCHANT_ID:"123"}, routes:{[merchant]:{
  warehouses:[{address:"not included"}],
  services:[{serviceName:"Pakket",active:true,currencyCode:"EUR",deliveryCountries:["BE"],
    rateGroups:[{applicableShippingLabels:["klein"],singleValue:{flatRate:{amountMicros:"12500000",currencyCode:"EUR"}}},
      {mainTable:{rows:[]}}]}]
}}});
const result = await shipping({},m.ctx);
assert.equal(result.services[0].rates[0].price.value,"12.50");
assert.equal(result.services[0].rates[1].price,null);
assert(!JSON.stringify(result).includes("not included"));
await fails(shipping({account:"123/other"},m.ctx),"invalid_input");
assert.equal(m.requests.length,1);
await fails(shipping({},makeCtx({vars:{MERCHANT_ID:"123"},routes:{[merchant]:{__status:403}}}).ctx),"source_auth_failed");

const vars={CUSTOMER_ID:"1234567890",LOGIN_CUSTOMER_ID:"9876543210"};
const calls:any[]=[];
const a=makeCtx({vars,routes:{},calls:{conversion_action_page:async(body:any)=>{
  calls.push(body);
  return body.pageToken ?
    {results:[{conversionAction:{id:"2",category:"PURCHASE",primaryForGoal:false}}]} :
    {results:[{conversionAction:{id:"1",primaryForGoal:true,googleAnalytics4Settings:{eventName:"purchase",propertyId:"123"}}}],nextPageToken:"next"};
}}});
const report=await ads({query:"ignored"},a.ctx);
assert.equal(report.complete,true);
assert.equal(report.actions[0].event,"purchase");
assert.equal(report.actions[1].primary,false);
assert.deepEqual(calls,[{account:vars.CUSTOMER_ID,manager:vars.LOGIN_CUSTOMER_ID},
  {account:vars.CUSTOMER_ID,manager:vars.LOGIN_CUSTOMER_ID,pageToken:"next"}]);
assert.equal(a.requests.length,0);
await fails(ads({},makeCtx({vars:{CUSTOMER_ID:"12/34"},routes:{}}).ctx),"invalid_input");
const repeated=makeCtx({vars,routes:{},calls:{conversion_action_page:async()=>({nextPageToken:"x"})}});
assert.equal((await ads({},repeated.ctx)).complete,false);
import {readFileSync} from "node:fs";
const manifest=JSON.parse(readFileSync(new URL("../connectors/google-ads/connector.json",import.meta.url),"utf8"));
const page=manifest.tools.find((t:any)=>t.name==="conversion_action_page");
assert(page.readsWithPost && page.level==="read");
assert.match(page.params.query.default,/FROM conversion_action/);
assert.deepEqual(page.params.query.enum,[page.params.query.default]);
// Every Ads function uses the same API version, so an upgrade cannot leave one behind.
assert.deepEqual([...new Set(manifest.tools.map((t:any)=>t.path.split("/")[1]))],["v26"]);
console.log("Merchant and Ads read-only mocks passed");
