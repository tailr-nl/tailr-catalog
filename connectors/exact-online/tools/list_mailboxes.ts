import { collect, divisionInfo, divisionOf, GUID, type Row } from "./lib/exact";

/**
 * Mailboxen van Exact voor deze administratie, om het adres te vinden waar bonnen naartoe gemaild worden.
 * Het adres kan veranderen (bijv. als iemand in Exact een nieuw adres aanmaakt), dus lees het telkens op.
 * - mailboxes: alle mailbox/Mailboxes die Exact teruggeeft (niet gefilterd op ForDivision: het
 *   inkoopadres (…@inkoop.exactonline.nl) kwam met dat filter niet mee), met this_division
 * - scan_mailbox: het inkoopadres van deze administratie (…@inkoop.exactonline.nl)
 * - default_mailbox: read/mailbox/DefaultMailbox (de digitale postbus)
 * - preferred_for_operation: read/mailbox/PreferredMailboxForOperation?operation=1 en =2
 *   (inkoopfactuur zonder en met details), met IsScanServiceMailbox
 * Alleen lezen. Mailboxadressen zijn adressen bij Exact, geen gegevens van klanten.
 */
const FIELDS = ["ID", "Mailbox", "ForDivision", "Type", "Publish", "ValidFrom", "ValidTo"];
// Extra velden; geeft Exact daarop een fout, dan valt de functie terug op FIELDS
const FIELDS_EXTRA = [...FIELDS, "Description", "ForDivisionDescription", "IsScanServiceMailbox"];
const INKOOP = /@inkoop\.exactonline\.[a-z.]+$/i;
const TYPES: Record<number, string> = { 0: "unknown", 1: "exact", 2: "government", 3: "manual_input" };

function guidOrNull(v: unknown): string | null {
  return typeof v === "string" && GUID.test(v.toLowerCase()) ? v.toLowerCase() : null;
}

/** Eén rij uit een read/mailbox-functie; Exact geeft d als object of d.results als lijst */
function firstRow(res: any): Row | null {
  const d = res?.data?.d;
  if (Array.isArray(d)) return d[0] ?? null;
  if (Array.isArray(d?.results)) return d.results[0] ?? null;
  return d && typeof d === "object" ? d : null;
}

function readView(row: Row | null) {
  if (!row) return null;
  return {
    id: guidOrNull(row.ID),
    mailbox: typeof row.Mailbox === "string" ? row.Mailbox : null,
    description: typeof row.Description === "string" ? row.Description : null,
    for_division: row.ForDivision ?? null,
    is_scan_service_mailbox: typeof row.IsScanServiceMailbox === "boolean" ? row.IsScanServiceMailbox : null,
    type: row.Type ?? null,
  };
}

async function readMailbox(ctx: any, path: string, query?: Record<string, string | number>) {
  try {
    const res = await ctx.request({ method: "GET", path, ...(query ? { query } : {}) });
    return { result: readView(firstRow(res)), error: null as string | null };
  } catch (e: any) {
    return { result: null, error: `${e?.code ?? "source_error"}${e?.status ? ` (HTTP ${e.status})` : ""}` };
  }
}

export default async function listMailboxes(_args: Record<string, never>, ctx: any) {
  const division = divisionOf(ctx);
  let r;
  let fieldsUsed = "extended";
  try {
    r = await collect(ctx, "mailbox/Mailboxes", FIELDS_EXTRA, undefined, { maxRows: 100, maxPages: 3 });
  } catch {
    fieldsUsed = "basic";
    r = await collect(ctx, "mailbox/Mailboxes", FIELDS, undefined, { maxRows: 100, maxPages: 3 });
  }
  const mailboxes = r.items.map((m) => ({
    id: guidOrNull(m.ID),
    mailbox: typeof m.Mailbox === "string" ? m.Mailbox : null,
    description: typeof m.Description === "string" ? m.Description : null,
    for_division: m.ForDivision ?? null,
    for_division_description: typeof m.ForDivisionDescription === "string" ? m.ForDivisionDescription : null,
    this_division: m.ForDivision != null && String(m.ForDivision) === String(division),
    is_scan_service_mailbox: typeof m.IsScanServiceMailbox === "boolean" ? m.IsScanServiceMailbox : null,
    type: m.Type ?? null,
    type_label: typeof m.Type === "number" ? (TYPES[m.Type] ?? "unknown") : null,
    publish: m.Publish ?? null,
    valid_to: m.ValidTo ?? null,
  }));
  // Inkoopadres van deze administratie; zonder ForDivision alleen als er precies één inkoopadres is
  const inkoop = mailboxes.filter((m) => m.mailbox && INKOOP.test(m.mailbox));
  const own = inkoop.filter((m) => m.this_division);
  const pick = own.length === 1 ? own[0] : own.length === 0 && inkoop.length === 1 && inkoop[0].for_division == null ? inkoop[0] : null;
  const def = await readMailbox(ctx, `/${division}/read/mailbox/DefaultMailbox`);
  const op1 = await readMailbox(ctx, `/${division}/read/mailbox/PreferredMailboxForOperation`, { operation: 1 });
  const op2 = await readMailbox(ctx, `/${division}/read/mailbox/PreferredMailboxForOperation`, { operation: 2 });
  return {
    division: await divisionInfo(ctx),
    scan_mailbox: pick ? { id: pick.id, mailbox: pick.mailbox, description: pick.description, for_division: pick.for_division } : null,
    scan_mailbox_candidates: inkoop.length,
    fields_used: fieldsUsed,
    mailboxes,
    count: mailboxes.length,
    default_mailbox: def.result,
    preferred_for_operation: {
      "1_purchase_invoice_without_details": op1.result,
      "2_purchase_invoice_with_details": op2.result,
    },
    errors: { default_mailbox: def.error, operation_1: op1.error, operation_2: op2.error },
    complete: r.complete && !def.error && !op1.error && !op2.error,
    limitations: [
      "mailboxes: all mailboxes Exact returns for this connection (at most 100), not only this administration; this_division marks the ones with ForDivision = this administration.",
      "preferred_for_operation is what Exact returns for read/mailbox/PreferredMailboxForOperation; is_scan_service_mailbox comes from Exact.",
      "scan_mailbox is this administration's purchase address (...@inkoop.exactonline.nl): the one with ForDivision = this administration, or the only one without ForDivision. null if there is none or more than one (see mailboxes). The address can change in Exact: read it again before sending, do not store it.",
      "preferred_for_operation is Exact's internal scan service address (shared, e.g. scanning.go2ubl@exactonline.nl). Do not mail receipts to it; use scan_mailbox.",
      "Mail to this address is only accepted from senders listed under 'Allowed senders' in Exact (My digital mailboxes); other mail ends up under 'Blocked e-mails'.",
    ],
  };
}
