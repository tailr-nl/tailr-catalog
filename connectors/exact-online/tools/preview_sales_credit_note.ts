import { divisionInfo } from "./lib/exact";
import { planCredit, type CreditArgs } from "./lib/credit";

/**
 * Het voorstel voor een creditnota bij een verwerkte verkoopfactuur, zonder iets in Exact te
 * schrijven: regels uit de factuur met een negatief aantal, btw en totalen zoals
 * create_sales_credit_note_draft ze zou aanmaken, en eerdere creditnota's bij die factuur.
 */
export default async function previewSalesCreditNote(args: CreditArgs, ctx: any) {
  const plan = await planCredit(args, ctx);
  return {
    division: await divisionInfo(ctx),
    created: false,
    preview: plan.preview,
    possible_duplicate: plan.possibleDuplicates.length > 0,
    notes: [
      "Nothing was created. Summarise this preview for the user (invoice it credits, customer, date, lines, VAT, totals, earlier credit notes) and call create_sales_credit_note_draft with the same input only after a yes.",
      "Amounts come from the original invoice in Exact, so they match it. A web shop refund can differ by a cent because the shop calculates with more decimals; mention any difference to the user.",
      ...(plan.possibleDuplicates.length ? ["There is already an unprocessed credit note for this invoice or with the same total (preview.possible_duplicates). Mention it to the user; create_sales_credit_note_draft refuses unless allow_possible_duplicate."] : []),
    ],
  };
}
