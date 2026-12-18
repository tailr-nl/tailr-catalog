export default async function purchase({order:o}:any, ctx:any) {
  const valid = (x:any) => Number.isSafeInteger(x) && x >= 0;
  if (!o || o.stream !== ctx.vars.MEASUREMENT_ID || !/^G-[A-Z0-9]{6,20}$/.test(o.stream) ||
      o.consent !== true || typeof o.client !== "string" || !/^\d{1,20}\.\d{1,20}$/.test(o.client) ||
      !valid(o.number) || !o.number || !valid(o.time) || o.time > ctx.now + 60000 ||
      ctx.now-o.time >= 72*3600000 || !valid(o.tax) || !valid(o.shipping) ||
      !valid(o.value) || !Array.isArray(o.items) || !o.items.length || o.items.length>200)
    ctx.fail("invalid_input","Invalid purchase");
  let sum = 0;
  const items = o.items.map((r:any)=>{
    if (!r || !valid(r.id) || !r.id || !valid(r.count) || !r.count || !valid(r.cents))
      ctx.fail("invalid_input","Invalid item");
    sum += r.cents;
    return {item_id:"gla_"+r.id, quantity:r.count, price:r.cents/100/r.count};
  });
  if (sum !== o.value) ctx.fail("invalid_input","Amount mismatch");
  const params = {transaction_id:String(o.number), currency:"EUR", value:o.value/100,
    tax:o.tax/100, shipping:o.shipping/100, items};
  const res = await ctx.request({method:"POST",path:"/mp/collect",query:{measurement_id:o.stream},
    body:{client_id:o.client,timestamp_micros:o.time*1000,
      consent:{ad_user_data:"DENIED",ad_personalization:"DENIED"},events:[{name:"purchase",params}]}});
  if (res.status < 200 || res.status >= 300) ctx.fail("source_error","Delivery failed");
  return {accepted:true,transaction_id:params.transaction_id};
}
