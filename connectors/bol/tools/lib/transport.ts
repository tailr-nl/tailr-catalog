const TRACK = /^[0-9A-Za-z-]{4,64}$/;

/**
 * Alle vervoerderscodes uit de documentatie van bol (Retailer API v10). bol mengt streepjes en
 * liggende streepjes; de lijst voorkomt dat een bijna goede code pas later als FAILURE terugkomt.
 */
export const TRANSPORTERS = [
  "TNT", "TNT_BRIEF", "TNT-EXTRA", "TNT-EXPRESS", "BPOST_BE", "BPOST_BRIEF", "BRIEFPOST", "BUDBEE", "COURIER", "CYCLOON",
  "DHL", "DHL_DE", "DHL-GLOBAL-MAIL", "DHL-SD", "DHLFORYOU", "DPD-BE", "DPD-NL", "DRAGONFLY", "DYL", "FEDEX_BE", "FEDEX_NL",
  "GLS", "GOFO", "HERMES", "OTHER", "PACKS", "PARCEL-NL", "PES", "TRANSMISSION", "TRUNKRS", "TSN", "UPS",
];

/** De vervoerderscode van bol, in hoofdletters. */
export function transporterOf(ctx: any, value: unknown): string {
  const code = String(value ?? "").trim().toUpperCase();
  if (!TRANSPORTERS.includes(code)) ctx.fail("invalid_input", `transporter_code must be one of ${TRANSPORTERS.join(", ")}`);
  return code;
}

/** De kale track-and-tracecode, of een lege tekst als er geen is gegeven. */
export function trackOf(ctx: any, value: unknown): string {
  const track = String(value ?? "").trim();
  if (track && !TRACK.test(track)) ctx.fail("invalid_input", "track_and_trace must be the bare tracking code (4 to 64 letters, digits or dashes), not a link");
  return track;
}
