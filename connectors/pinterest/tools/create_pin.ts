import { httpsUrl, idOf, rethrow, sandboxSetting, shapePin, textMax, type Row } from "./lib/pinterest";

/**
 * Plaatst één pin met een afbeelding van een adres (media_source image_url) op een eigen bord.
 *
 * Eerst controleert de functie de invoer (lengtes zoals Pinterest ze toestaat, https, en met
 * ALLOWED_DOMAINS alleen afbeeldingen en links uit de eigen winkel). Daarna kijkt hij naar de
 * nieuwste pins op het bord: staat daar al een pin met dezelfde link en titel, dan weigert hij
 * (conflict, possible_duplicate), tenzij allow_duplicate. Zo plaatst een herhaalde aanroep niet
 * twee keer dezelfde pin.
 */
export default async function createPin(args: Row, ctx: any) {
  const boardRaw = args.board_id ?? ctx.vars?.DEFAULT_BOARD_ID;
  if (boardRaw === undefined || boardRaw === null || String(boardRaw).trim() === "") {
    ctx.fail("invalid_input", "No board_id given and no default board set for this connection. Choose one with list_boards.");
  }
  const boardId = idOf(ctx, boardRaw, "board_id");
  const imageUrl = httpsUrl(ctx, args.image_url, "image_url", 2048);
  const title = textMax(ctx, args.title, "title", 100, true) as string;
  const description = textMax(ctx, args.description, "description", 800);
  const link = httpsUrl(ctx, args.link, "link", 2048);
  const altText = textMax(ctx, args.alt_text, "alt_text", 500);
  if (args.allow_duplicate !== undefined && args.allow_duplicate !== null && typeof args.allow_duplicate !== "boolean") {
    ctx.fail("invalid_input", "allow_duplicate must be true or false");
  }

  if (!args.allow_duplicate) {
    let recent: Row[] = [];
    try {
      const res = await ctx.request({ method: "GET", path: `/boards/${boardId}/pins`, query: { page_size: 50 } });
      recent = Array.isArray(res.data?.items) ? res.data.items : [];
    } catch (e: any) {
      rethrow(ctx, e, `Board ${boardId}`);
    }
    const same = recent.find((p) => p.link === link && (p.title ?? "") === title);
    if (same) {
      ctx.fail(
        "conflict",
        `possible_duplicate: board ${boardId} already has pin ${same.id} with the same title and link. Pass allow_duplicate: true only if the user wants a second pin.`,
      );
    }
  }

  const body: Row = {
    board_id: boardId,
    title,
    link,
    media_source: { source_type: "image_url", url: imageUrl },
  };
  if (description !== undefined) body.description = description;
  if (altText !== undefined) body.alt_text = altText;

  let created: Row;
  try {
    created = (await ctx.request({ method: "POST", path: "/pins", body })).data ?? {};
  } catch (e: any) {
    // Een app met Trial-toegang mag op api.pinterest.com geen pins maken: Pinterest antwoordt met 403
    if (Number(e?.status ?? 0) === 403 && sandboxSetting(ctx) !== "api-sandbox") {
      ctx.fail(
        "source_auth_failed",
        "Pinterest refused to create the pin (403). An app with Trial access cannot create pins on api.pinterest.com. Request Standard access for the app on developers.pinterest.com, or set the setting Pinterest API to api-sandbox to test in the sandbox (pins there are not on your real account).",
      );
    }
    rethrow(ctx, e, `Board ${boardId}`);
  }
  if (!created!.id) ctx.fail("source_error", "Pinterest did not return the id of the new pin");
  ctx.log(`pin ${created!.id} on board ${boardId}`);
  return { created: true, pin: shapePin(created!) };
}
