import { appList, type ListArgs } from "./lib/lists";

/** Relaties voor een app, met eigen velden en filter. De AI gebruikt search_accounts. */
export default (args: ListArgs, ctx: any) => appList(ctx, "crm/Accounts", args, ["Phone", "BankAccounts"]);
