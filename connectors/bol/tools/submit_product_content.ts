import { V10, send, type Row } from "./lib/bol";
import { MAX_PRODUCTS, languageOf, productOf } from "./lib/content";

/**
 * Productcontent aanleveren bij bol (Product Content API v10, POST /retailer/content/products).
 * bol neemt één product per verzoek; deze functie stuurt er hooguit tien na elkaar. Eerst wordt
 * alle invoer gecontroleerd: is één product fout, dan gaat er niets naar bol.
 *
 * bol antwoordt 202 met een processStatusId en verwerkt de content later. Volgen met
 * get_process_status; bij SUCCESS is entityId de uploadId voor get_content_upload_report
 * (dat rapport is er na ongeveer een uur, en blijft 28 dagen bewaard).
 *
 * Gaat een verzoek mis nadat eerdere producten al zijn verstuurd, dan staat dat per product in
 * het antwoord (sent false met error), zodat duidelijk is wat bol wel heeft. Bij de limiet van
 * bol (rate_limited) stopt de functie; de rest staat dan op sent false, not_sent true.
 */
export default async function submitProductContent(args: Row, ctx: any) {
  const language = languageOf(ctx, args.language);
  const list = Array.isArray(args.products) ? args.products : args.products && typeof args.products === "object" ? [args.products] : [];
  if (!list.length) ctx.fail("invalid_input", 'products must be a list of 1 to 10 products: [{ "ean": "…", "attributes": { "Name": "…", "Description": "…" }, "assets": [{ "url": "…", "labels": ["FRONT"] }] }]');
  if (list.length > MAX_PRODUCTS) ctx.fail("invalid_input", `At most ${MAX_PRODUCTS} products per call; bol takes one product per request`);
  const products = list.map((p: unknown, i: number) => productOf(ctx, p, i, language));
  const eans = products.map((p: Row) => p.ean);
  const dupe = eans.find((e: string, i: number) => eans.indexOf(e) !== i);
  if (dupe) ctx.fail("invalid_input", `EAN ${dupe} is given twice; send all content of one product together`);

  const results: Row[] = [];
  let stopped = false;
  let firstError: unknown;
  for (const p of products) {
    const base: Row = {
      ean: p.ean,
      attributes: p.body.attributes.map((a: Row) => a.id),
      assets: (p.body.assets ?? []).length,
    };
    if (p.skipped.length) base.skipped_empty = p.skipped;
    if (p.removedTags.length) base.description_removed_tags = p.removedTags;
    if (p.missingNew.length) base.missing_for_new_product = p.missingNew;
    if (p.missingLevel1.length) base.missing_for_level_1 = p.missingLevel1;
    if (stopped) {
      results.push({ ...base, sent: false, not_sent: true });
      continue;
    }
    try {
      const res = await send(ctx, "POST", "/retailer/content/products", p.body, "bol reports a conflict for this product", V10);
      const d: Row = res.data ?? {};
      results.push({
        ...base,
        sent: true,
        process_status_id: d.processStatusId ?? null,
        status: d.status ?? null,
        event_type: d.eventType ?? null,
      });
    } catch (e: any) {
      firstError ??= e;
      const code = String(e?.code ?? "upstream_error");
      results.push({ ...base, sent: false, error: { code, message: String(e?.message ?? e).slice(0, 500) } });
      if (code === "rate_limited" || code === "source_auth_failed") stopped = true;
    }
  }

  const sent = results.filter((r) => r.sent).length;
  if (!sent && results.length === 1) {
    // Eén product dat niet aankwam: gewoon de fout van bol doorgeven
    throw firstError;
  }
  return {
    language,
    sent,
    failed: results.length - sent,
    products: results,
    next:
      "Follow each process_status_id with get_process_status. SUCCESS means bol saved the content and started processing; entity_id is then the upload_id. About an hour later, get_content_upload_report with that upload_id shows per attribute and asset whether bol published or declined it, and why. missing_for_new_product only matters when bol does not know the EAN yet.",
  };
}
