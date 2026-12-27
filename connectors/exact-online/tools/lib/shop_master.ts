import {collect, divisionOf, type Row} from "./exact";
import {check, checks, guid} from "./shop";

export function field(ctx: any, v: unknown, limit: number): string {
  if (typeof v !== "string" || !v.trim() || v !== v.trim() || v.length > limit || /[\x00-\x1f\x7f]/.test(v)) {
    ctx.fail("invalid_input", "Check the customer or item fields.");
  }
  return v as string;
}

// An email address is no proof of identity: tell the caller what differs, so that it can stop.
const COMPARE = ["Name","AddressLine1","Postcode","City","Country"];
const same = (a: unknown, b: unknown) => {
  const plain = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return plain(a) === plain(b);
};
function differences(row: Row, body: Row): string[] {
  const changed = COMPARE.filter((f) => !same(row[f], body[f]));
  return !body.VATNumber && row.VATNumber ? [...changed, "VATNumber"] : changed;
}

// Re-check immediately before creation. Never update an existing account or item.
export async function ensure(ctx: any, division: string, resource: "crm/Accounts"|"logistics/Items",
                             key: "Email"|"Code", body: Row) {
  check(ctx, division === divisionOf(ctx), "input.division");
  const label = key === "Code" ? "item" : "customer";
  const value = body[key];
  const fields = ["ID","Division",key,...(key === "Code" ? ["IsSalesItem"] : ["Status","VATNumber",...COMPARE])];
  async function find(step: string) {
    const r = await collect(ctx, resource, fields, key + " eq '" + value.replace(/'/g,"''") + "'", {maxRows:2,maxPages:2});
    // Exact does not refuse a second customer with the same email address. Two requests at the same moment can both find
    // nothing and both write; the one that reads back last then sees two, and stops here.
    if (step === "customer.created" && r.items.length > 1) ctx.fail("conflict", "The customer was created, but there is now more than one customer with this email address: another request created one at the same time. Do not create it again; merge them in Exact first. (check: customer.created.count)");
    checks(ctx, step, {complete: r.complete, count: r.items.length <= 1});
    const row = r.items[0];
    if (!row) return null;
    checks(ctx, step, {
      ID: guid(row.ID),
      Division: String(row.Division) === division,
      [key]: typeof row[key] === "string" && row[key].toLowerCase() === value.toLowerCase()
    });
    if (key === "Code") check(ctx, row.IsSalesItem === true, step + ".IsSalesItem");
    else checks(ctx, step, {Status: row.Status === "C", VATNumber: !body.VATNumber || row.VATNumber === body.VATNumber});
    return row;
  }
  const existing = await find(label + ".existing");
  if (existing) return {id:existing.ID,created:false,...(key === "Email" ? {differs:differences(existing,body)} : {})};
  const res = await ctx.request({method:"POST",path:"/"+division+"/"+resource,body});
  const id = res.data?.d?.ID;
  check(ctx, guid(id), label + ".response.ID");
  check(ctx, (await find(label + ".created"))?.ID === id, label + ".created.ID");
  return {id,created:true};
}
