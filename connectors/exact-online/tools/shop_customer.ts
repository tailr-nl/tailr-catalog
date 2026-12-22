import {type Row} from "./lib/exact";
import {check} from "./lib/shop";
import {ensure,field} from "./lib/shop_master";

export default async function customer(a: Row, ctx: any) {
  const email = field(ctx,a.email,100).toLowerCase();
  check(ctx,/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(email),"input.email");
  check(ctx,!/[@.]bol\.com$/.test(email),"input.email.domain");
  check(ctx,a.country === "NL" || a.country === "BE","input.country");
  const body: Row = {Status:"C",Name:field(ctx,a.name,100),Email:email,AddressLine1:field(ctx,a.address,100),
    City:field(ctx,a.city,60),Postcode:field(ctx,a.postcode,12),Country:a.country};
  if (a.vat_number !== undefined) body.VATNumber=field(ctx,a.vat_number,32);
  return ensure(ctx,a.division,"crm/Accounts","Email",body);
}
