import { collect, divisionInfo, divisionOf, documentUrl, GUID, type Row } from "./lib/exact";

/**
 * Een opmerking van de gebruiker bij een document in Exact zetten (tekstveld Body).
 *
 * - Voegt toe achter wat er al staat, met datum en "Tailr" ervoor; bestaande tekst blijft staan.
 * - Leest het document eerst (bestaat het, wat staat er al) en vlak voor het schrijven nog eens: is de
 *   tekst intussen veranderd, dan stopt de functie zonder iets te schrijven. Exact vervangt altijd het
 *   hele veld en kent geen voorwaarde bij het schrijven; tussen die laatste keer lezen en het schrijven
 *   blijft dus een klein moment over. Daarna leest ze het document ter controle.
 * - Geeft de bestaande tekst niet terug, alleen of die er was (lezen: list_documents met include_body).
 * - Eén PUT met alleen Body; verder verandert er niets aan het document.
 */
const FIELDS = ["ID", "HID", "Subject", "Type", "TypeDescription", "Body"];
const NOTE_MAX = 500;
const BODY_LIMIT = 4000;
const ZERO_GUID = "00000000-0000-0000-0000-000000000000";

/** De leesbare tekst van een HTML-veld, of null als er niets staat. */
function plain(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();
  return text || null;
}

async function findDocument(ctx: any, args: { document_id?: string; document_number?: number }): Promise<Row> {
  let filter: string;
  if (args.document_id !== undefined && args.document_id !== null && args.document_id !== "") {
    const id = String(args.document_id).toLowerCase();
    if (!GUID.test(id) || id === ZERO_GUID) ctx.fail("invalid_input", "document_id must be the GUID of a document (see list_documents or check_uploads)");
    filter = `ID eq guid'${id}'`;
  } else {
    const n = args.document_number;
    if (!Number.isInteger(n) || (n as number) < 1 || (n as number) > 999_999_999) ctx.fail("invalid_input", "Give document_id or document_number (the document number in Exact, a whole number)");
    filter = `HID eq ${n}`;
  }
  const r = await collect(ctx, "documents/Documents", FIELDS, filter, { maxRows: 5, maxPages: 1 });
  if (r.items.length === 0) ctx.fail("not_found", "No document found with that id or number in this administration");
  if (r.items.length > 1) ctx.fail("invalid_input", "More than one document has that number; use document_id");
  return r.items[0]!;
}

export default async function addDocumentNote(args: { document_id?: string; document_number?: number; note: string }, ctx: any) {
  const note = typeof args.note === "string" ? args.note.replace(/\r\n?/g, "\n").trim() : "";
  if (note.length < 2 || note.length > NOTE_MAX) ctx.fail("invalid_input", `note must be 2–${NOTE_MAX} characters`);
  if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(note)) ctx.fail("invalid_input", "note must not contain control characters (line breaks are fine)");
  if (/<[a-z!/][^>]*>/i.test(note)) ctx.fail("invalid_input", "note must be plain text, without HTML tags");

  const doc = await findDocument(ctx, args);
  const id = String(doc.ID).toLowerCase();
  const before = typeof doc.Body === "string" ? doc.Body : "";
  const line = `[${ctx.today ?? String(ctx.now ?? "").slice(0, 10)} Tailr] ${note}`;
  // Exact toont Body als HTML: tekens escapen en regels met <br> scheiden, anders komt alles op één regel
  const html = line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
  // Een veld met alleen lege HTML (bijv. na wissen in Exact) telt als leeg
  const hasText = plain(before) !== null;
  const body = hasText ? `${before.replace(/(\s|<br\s*\/?>|&nbsp;)+$/gi, "")}<br><br>${html}` : html;
  if (body.length > BODY_LIMIT) ctx.fail("invalid_input", `The document text would become longer than ${BODY_LIMIT} characters; use a shorter note`);

  const latest = await collect(ctx, "documents/Documents", FIELDS, `ID eq guid'${id}'`, { maxRows: 1, maxPages: 1 });
  if (latest.items.length !== 1 || (typeof latest.items[0]!.Body === "string" ? latest.items[0]!.Body : "") !== before) ctx.fail("conflict", "The text of this document was changed by someone else at this moment; nothing was written. Try again");

  await ctx.request({ method: "PUT", path: `/${divisionOf(ctx)}/documents/Documents(guid'${id}')`, body: { Body: body } });

  // Ter controle opnieuw lezen
  let verified: boolean | null = null;
  try {
    const r = await collect(ctx, "documents/Documents", FIELDS, `ID eq guid'${id}'`, { maxRows: 1, maxPages: 1 });
    const after = typeof r.items[0]?.Body === "string" ? r.items[0]!.Body : null;
    // Exact kan de HTML anders opslaan (bijv. <br /> of extra tags): vergelijk de leesbare tekst
    const flat = (t: string | null) => (t ?? "").replace(/\s+/g, " ").trim();
    const text = flat(plain(after));
    verified = after !== null && text.includes(flat(line)) && text.includes(flat(plain(before)));
  } catch {
    verified = null;
  }

  return {
    division: await divisionInfo(ctx),
    document: {
      id,
      number: doc.HID ?? null,
      subject: typeof doc.Subject === "string" ? doc.Subject : null,
      type: doc.Type ?? null,
      type_description: doc.TypeDescription ?? null,
      exact_url: documentUrl(ctx, id),
    },
    added: line,
    had_existing_text: hasText,
    replaced_empty_markup: !hasText && before.length > 0,
    verified,
    limitations: [
      "had_existing_text says whether the document already had text; that text is kept and not returned here.",
      "The note is added to the document's text field (Body) in Exact, after any existing text; nothing else on the document changes.",
      "verified = true: the note was read back from Exact. false: the note or the earlier text is not there as expected. null: the read-back failed. In both cases check the document in Exact (exact_url) before adding it again.",
      "For an upload, add the note to the recognised purchase invoice (type 20) that the bookkeeper processes, not only to the raw scan (type 202); see check_uploads.",
    ],
  };
}
