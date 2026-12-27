import { ARG_KEYS, processDraft, type ProcessArgs } from "./lib/process";

/** Eén klaargezette verkoopfactuur definitief verwerken in Exact, zonder haar te mailen of te versturen (zie lib/process). */
export default async function processSalesInvoice(args: ProcessArgs, ctx: any) {
  return processDraft(args, ctx, {
    type: 8020,
    noun: "invoice",
    argKeys: ARG_KEYS,
    badTotal: (total) => total.lt(0) ? "this sales invoice has a negative total; nothing was processed. Make a credit note instead, or process it in Exact" : null,
    doneNote: "It can only be reversed with a credit note (preview_sales_credit_note).",
  });
}
