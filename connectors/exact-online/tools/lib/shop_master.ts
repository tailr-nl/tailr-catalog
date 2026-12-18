import {collect, divisionOf, type Row} from "./exact";
import {check, guid} from "./shop";

export function field(ctx: any, v: unknown, limit: number): string {
  if (typeof v !== "string" || !v.trim() || v !== v.trim() || v.length > limit || /[\x00-\x1f\x7f]/.test(v)) {
    ctx.fail("invalid_input", "Check the customer or item fields.");
  }
  return v as string;
}

// Re-check immediately before creation. Never update an existing account or item.
export async function ensure(ctx: any, division: string, resource: "crm/Accounts"|"logistics/Items",
                             key: "Email"|"Code", body: Row) {
  check(ctx, division === divisionOf(ctx));
  const value = body[key];
  const fields = ["ID","Division",key,...(key === "Code" ? ["IsSalesItem"] : ["Status","VATNumber"])];
  async function find() {
    const r = await collect(ctx, resource, fields, key + " eq '" + value.replace(/'/g,"''") + "'", {maxRows:2,maxPages:2});
    check(ctx, r.complete && r.items.length <= 1);
    const row = r.items[0];
    if (!row) return null;
    check(ctx, guid(row.ID) && String(row.Division) === division && typeof row[key] === "string"
      && row[key].toLowerCase() === value.toLowerCase());
    if (key === "Code") check(ctx, row.IsSalesItem === true);
    else check(ctx, row.Status === "C" && (!body.VATNumber || row.VATNumber === body.VATNumber));
    return row.ID;
  }
  const existing = await find();
  if (existing) return {id:existing,created:false};
  const res = await ctx.request({method:"POST",path:"/"+division+"/"+resource,body});
  const id = res.data?.d?.ID;
  check(ctx, guid(id) && await find() === id);
  return {id,created:true};
}
