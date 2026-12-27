import { Decimal } from "@tailr/connector";
import { money, sum } from "./lib/exact";
import { checkRoom, creditRoom, remarkFor } from "./lib/credit";
import { ARG_KEYS, processDraft, type ProcessArgs } from "./lib/process";
import { sameGuid } from "./lib/shop";

/**
 * Eén klaargezette creditnota (soort 8021) definitief verwerken in Exact, ook voor een deel van een factuur,
 * zonder haar te mailen of te versturen. Zelfde opzet als process_sales_invoice (zie lib/process).
 *
 * Extra: het concept noemt in Opmerkingen de factuur die het crediteert (dat zet create_sales_credit_note_draft),
 * hoort bij dezelfde klant en valuta, en crediteert samen met de andere creditnota's bij die factuur niet meer
 * dan er is gefactureerd, in aantal en in bedrag (lib/credit). De andere creditnota's worden gelezen vlak voor
 * het concept, en het concept vlak voor het verwerken.
 */
interface Args extends ProcessArgs { expected_credits_invoice_number: number }

const KEYS = new Set([...ARG_KEYS, "expected_credits_invoice_number"]);

export default async function processSalesCreditNote(args: Args, ctx: any) {
  const n = args?.expected_credits_invoice_number;
  const result = await processDraft(args, ctx, {
    type: 8021,
    noun: "credit note",
    argKeys: KEYS,
    badTotal: (total) => !total.lt(0) ? "a credit note must have a negative total; nothing was processed. Check it in Exact" : null,
    prepare: async (ctx, id) => {
      if (!Number.isInteger(n) || n < 1 || n > 2147483647) ctx.fail("invalid_input", "expected_credits_invoice_number must be the number of the processed sales invoice this credit note is for");
      const room = await creditRoom(ctx, n, id);
      return ({ header, lines }) => {
        const no = "nothing was processed. Check it in Exact";
        if (String(header.Remarks ?? "").trim() !== remarkFor(n)) ctx.fail("conflict", `invoice: the remarks of this credit note do not say that it credits invoice ${n}; ${no}`);
        if (!sameGuid(header.InvoiceTo, room.customerId)) ctx.fail("conflict", `invoice: invoice ${n} is for another customer than this credit note; ${no}`);
        if (header.Currency !== room.invoice.Currency) ctx.fail("conflict", `invoice: invoice ${n} is in another currency than this credit note; ${no}`);
        // Een korting of toeslag op de hele creditnota zit niet in de regels, en telt dan niet mee in de grenzen
        const net = sum(lines.map((l) => new Decimal(String(l.AmountFC ?? 0))));
        if (header.AmountFCExclVat === null || header.AmountFCExclVat === undefined || money(net) !== money(new Decimal(String(header.AmountFCExclVat)))) ctx.fail("conflict", `total: the total excl. VAT of this credit note is not the sum of its lines; ${no}`);
        checkRoom(ctx, room, lines);
      };
    },
    doneNote: "It cannot be undone.",
    extraNotes: ["Matching the credit note against the invoice (afletteren) happens in Exact, not through this function."],
  });
  return { ...result, credits_invoice_number: n };
}
