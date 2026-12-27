import { payables, type PayablesArgs } from "./list_payables";

/** Openstaande leveranciersposten voor de AI: de leverancier als id en relatiecode, zonder naam en omschrijving. */
export default (args: PayablesArgs, ctx: any) => payables(args, ctx, false);
