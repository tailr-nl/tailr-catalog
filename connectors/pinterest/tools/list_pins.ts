import { idOf, intIn, rethrow, shapePin, type Row } from "./lib/pinterest";

/**
 * De eigen pins, nieuwste eerst: van het hele account (GET /pins) of van één bord
 * (GET /boards/{board_id}/pins). Compact: per pin titel, omschrijving, link, bord, afbeelding;
 * met include_metrics ook de cijfers van de laatste 90 dagen en sinds het begin (pin_metrics).
 */
export default async function listPins(args: Row, ctx: any) {
  const pageSize = intIn(ctx, args.page_size, "page_size", 1, 100, 25);
  const query: Row = { page_size: pageSize };
  if (args.bookmark !== undefined && args.bookmark !== null && args.bookmark !== "") {
    if (typeof args.bookmark !== "string" || args.bookmark.length > 500) ctx.fail("invalid_input", "bookmark must be the bookmark from the previous answer");
    query.bookmark = args.bookmark;
  }
  if (args.include_metrics !== undefined && args.include_metrics !== null && typeof args.include_metrics !== "boolean") {
    ctx.fail("invalid_input", "include_metrics must be true or false");
  }
  if (args.include_metrics) query.pin_metrics = true;

  let path = "/pins";
  let boardId: string | null = null;
  if (args.board_id !== undefined && args.board_id !== null && args.board_id !== "") {
    boardId = idOf(ctx, args.board_id, "board_id");
    path = `/boards/${boardId}/pins`;
  } else {
    // Alleen eigen pins, geen opgeslagen pins van anderen.
    query.pin_filter = "exclude_repins";
  }

  let data: Row;
  try {
    data = (await ctx.request({ method: "GET", path, query })).data ?? {};
  } catch (e: any) {
    rethrow(ctx, e, boardId ? `Board ${boardId}` : "Pins");
  }
  const items: Row[] = Array.isArray(data!.items) ? data!.items : [];
  return {
    board_id: boardId,
    count: items.length,
    pins: items.map(shapePin),
    bookmark: data!.bookmark ?? null,
  };
}
