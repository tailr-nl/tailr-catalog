import {type Row} from "./lib/exact";
import {ensure,field} from "./lib/shop_master";

export default async function item(a: Row, ctx: any) {
  return ensure(ctx,a.division,"logistics/Items","Code",{
    Code:field(ctx,a.code,30),Description:field(ctx,a.description,100),
    IsSalesItem:true,IsStockItem:false,IsPurchaseItem:false,SalesVatCode:"2"
  });
}
