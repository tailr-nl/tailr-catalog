import { V10, send, type Row } from "./lib/bol";
import { NAME_MAX, cleanDescription, cleanName } from "./lib/content";

/**
 * Welke productgroep (chunk) past bij een product, volgens bol (POST /retailer/content/chunk-recommendations).
 * bol gebruikt een model op naam en omschrijving en geeft de drie beste chunks met hun kans.
 * Dit verandert niets bij bol: POST is alleen hoe bol de vraag wil krijgen.
 * De chunk_id gaat als attribuut "Product Classification" mee in submit_product_content.
 */
export default async function getChunkRecommendations(args: Row, ctx: any) {
  const name = cleanName(String(args.name ?? ""));
  if (!name || name.length > NAME_MAX) ctx.fail("invalid_input", `name must be the product title, 1 to ${NAME_MAX} characters`);
  const attributes: Row[] = [{ id: "Name", values: [{ value: name }] }];
  if (args.description !== undefined && args.description !== null && String(args.description).trim() !== "") {
    const d = cleanDescription(String(args.description)).html;
    if (d.length > 10000) ctx.fail("invalid_input", "description is too long (more than 10000 characters)");
    if (d) attributes.push({ id: "Description", values: [{ value: d }] });
  }
  const res = await send(ctx, "POST", "/retailer/content/chunk-recommendations", { productContents: [{ attributes }] }, "bol reports a conflict", V10);
  const predictions: Row[] = (Array.isArray(res.data?.recommendations) ? res.data.recommendations : []).flatMap((r: Row) => (Array.isArray(r?.predictions) ? r.predictions : []));
  return {
    name,
    recommendations: predictions
      .map((p) => ({ chunk_id: String(p.chunkId ?? ""), probability: typeof p.probability === "number" ? p.probability : Number(p.probability ?? 0) }))
      .filter((p) => p.chunk_id)
      .sort((a, b) => b.probability - a.probability),
  };
}
