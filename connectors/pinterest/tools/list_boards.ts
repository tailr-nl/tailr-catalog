import { intIn, rethrow, sandboxSetting, type Row } from "./lib/pinterest";

/** Een bord zoals de connector het teruggeeft. */
function shapeBoard(b: Row): Row {
  return {
    id: b.id ?? null,
    name: b.name ?? null,
    description: b.description ?? null,
    privacy: b.privacy ?? null,
    pin_count: typeof b.pin_count === "number" ? b.pin_count : null,
    follower_count: typeof b.follower_count === "number" ? b.follower_count : null,
    created_at: b.created_at ?? null,
  };
}

/**
 * De borden van het gekoppelde account (GET /boards). Is de eerste pagina leeg, dan kijken we één keer
 * bij het account (GET /user_account): heeft dat wel borden, dan geen kale lege lijst maar items null
 * met een reden. Een account zonder borden houdt een lege lijst.
 */
export default async function listBoards(args: Row, ctx: any) {
  const pageSize = intIn(ctx, args.page_size, "page_size", 1, 250, 25);
  const query: Row = { page_size: pageSize };
  const paging = args.bookmark !== undefined && args.bookmark !== null && args.bookmark !== "";
  if (paging) {
    if (typeof args.bookmark !== "string" || args.bookmark.length > 500) ctx.fail("invalid_input", "bookmark must be the bookmark from the previous answer");
    query.bookmark = args.bookmark;
  }
  const environment = sandboxSetting(ctx) === "api-sandbox" ? "sandbox" : "live";

  let data: Row;
  try {
    data = (await ctx.request({ method: "GET", path: "/boards", query })).data ?? {};
  } catch (e: any) {
    rethrow(ctx, e, "Boards");
  }
  const raw = Array.isArray(data!.items) ? data!.items : null;
  const bookmark = data!.bookmark ?? null;
  if (raw === null) {
    return { environment, items: null, bookmark: null, reden_code: "onverwacht_antwoord", reden: "Pinterest gaf bij GET /boards geen lijst items terug.", bron_melding: data!.message ?? null };
  }
  if (raw.length || paging || bookmark) return { environment, items: raw.map(shapeBoard), bookmark };

  // Leeg op de eerste pagina: heeft het account echt geen borden?
  let account: Row;
  try {
    account = (await ctx.request({ method: "GET", path: "/user_account" })).data ?? {};
  } catch (e: any) {
    const status = Number(e?.status ?? 0) || null;
    const melding = String(e?.data?.message ?? e?.message ?? "onbekende fout");
    return {
      environment,
      items: null,
      bookmark: null,
      reden_code: "controle_mislukt",
      reden: "Pinterest gaf geen borden, en het aantal borden van het account kon niet worden opgevraagd. Of het account borden heeft, is onbekend.",
      bron_melding: status ? `HTTP ${status}: ${melding}` : melding,
    };
  }
  const count = typeof account.board_count === "number" ? account.board_count : null;
  if (count === 0) return { environment, items: [], bookmark: null };
  if (count === null) {
    return {
      environment,
      items: null,
      bookmark: null,
      board_count: null,
      reden_code: "aantal_onbekend",
      reden: "Pinterest gaf geen borden en noemt bij het account geen aantal borden. Of het account borden heeft, is onbekend.",
      bron_melding: null,
    };
  }
  if (environment === "sandbox") {
    return {
      environment,
      items: null,
      bookmark: null,
      board_count: count,
      reden_code: "sandbox_omgeving",
      reden: `De koppeling staat op de sandbox van Pinterest (instelling Pinterest-omgeving). Die geeft geen borden, terwijl het account volgens Pinterest ${count} borden heeft. Zet in Tailr Core de instelling Pinterest-omgeving op Echte account en klik daarna op Verbinden met Pinterest.`,
      bron_melding: null,
    };
  }
  return {
    environment,
    items: null,
    bookmark: null,
    board_count: count,
    reden_code: "bron_gaf_geen_borden",
    reden: `Pinterest gaf bij GET /boards een lege lijst, terwijl het account volgens Pinterest ${count} borden heeft. Mogelijk zijn de borden geheim (boards:read_secret wordt niet gevraagd) of is met een ander account ingelogd dan verwacht; controleer get_user_account en verbind zo nodig opnieuw met Pinterest.`,
    bron_melding: null,
  };
}
