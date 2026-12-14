import { addDays, dateOf, idOf, rethrow, todayUtc, type Row } from "./lib/pinterest";

/**
 * Vertoningen, opslagen en klikken over een periode: per pin (GET /pins/{id}/analytics, één
 * verzoek per pin) of voor het hele account (GET /user_account/analytics).
 *
 * Pinterest staat hoogstens 90 dagen terug toe en een periode van hoogstens 90 dagen; datums
 * zijn UTC. Zonder datums: de laatste 30 dagen tot en met gisteren.
 */

const PIN_METRICS = new Set([
  "IMPRESSION", "OUTBOUND_CLICK", "PIN_CLICK", "SAVE", "SAVE_RATE", "TOTAL_COMMENTS", "TOTAL_REACTIONS",
  "USER_FOLLOW", "PROFILE_VISIT", "VIDEO_MRC_VIEW", "VIDEO_10S_VIEW", "QUARTILE_95_PERCENT_VIEW",
  "VIDEO_V50_WATCH_TIME", "VIDEO_START", "VIDEO_AVG_WATCH_TIME",
]);
const ACCOUNT_METRICS = new Set([
  "ENGAGEMENT", "ENGAGEMENT_RATE", "IMPRESSION", "OUTBOUND_CLICK", "OUTBOUND_CLICK_RATE", "PIN_CLICK",
  "PIN_CLICK_RATE", "SAVE", "SAVE_RATE",
]);
const DEFAULT_METRICS = ["IMPRESSION", "SAVE", "PIN_CLICK", "OUTBOUND_CLICK"];
const MAX_PINS = 25;

function daily(group: Row | undefined): Row[] {
  const rows = Array.isArray(group?.daily_metrics) ? group!.daily_metrics : [];
  return rows.map((d: Row) => ({ date: d.date, data_status: d.data_status ?? null, metrics: d.metrics ?? {} }));
}

export default async function getPinAnalytics(args: Row, ctx: any) {
  const today = todayUtc(ctx);
  const end = args.end_date ? dateOf(ctx, args.end_date, "end_date") : addDays(today, -1);
  const start = args.start_date ? dateOf(ctx, args.start_date, "start_date") : addDays(end, -29);
  if (start > end) ctx.fail("invalid_input", "start_date must not be after end_date");
  if (start < addDays(today, -90)) ctx.fail("invalid_input", `Pinterest only keeps analytics for 90 days: start_date must be ${addDays(today, -90)} or later`);
  if (end > today) ctx.fail("invalid_input", "end_date must not be in the future");
  if (end > addDays(start, 90)) ctx.fail("invalid_input", "The period can be at most 90 days");

  let pinIds: string[] = [];
  if (args.pin_ids !== undefined && args.pin_ids !== null) {
    if (!Array.isArray(args.pin_ids)) ctx.fail("invalid_input", "pin_ids must be a list of pin ids");
    pinIds = [...new Set((args.pin_ids as unknown[]).map((p) => idOf(ctx, p, "pin_ids")))];
    if (pinIds.length > MAX_PINS) ctx.fail("invalid_input", `At most ${MAX_PINS} pins per call`);
  }
  const scope = pinIds.length ? "pins" : "account";
  const allowed = scope === "pins" ? PIN_METRICS : ACCOUNT_METRICS;

  let metrics = DEFAULT_METRICS;
  if (args.metric_types !== undefined && args.metric_types !== null) {
    if (!Array.isArray(args.metric_types) || args.metric_types.length === 0) ctx.fail("invalid_input", "metric_types must be a non-empty list");
    metrics = [...new Set((args.metric_types as unknown[]).map((m) => String(m).toUpperCase()))];
    for (const m of metrics) {
      if (!allowed.has(m)) ctx.fail("invalid_input", `metric ${m} is not available for ${scope === "pins" ? "a pin" : "the account"}. Use: ${[...allowed].join(", ")}`);
    }
  }
  if (args.include_daily !== undefined && args.include_daily !== null && typeof args.include_daily !== "boolean") {
    ctx.fail("invalid_input", "include_daily must be true or false");
  }
  const withDaily = args.include_daily === true;
  const query = { start_date: start, end_date: end, metric_types: metrics.join(",") };

  if (scope === "account") {
    let data: Row;
    try {
      data = (await ctx.request({ method: "GET", path: "/user_account/analytics", query })).data ?? {};
    } catch (e: any) {
      rethrow(ctx, e, "Account analytics");
    }
    const all = data!.all ?? {};
    return {
      scope,
      start_date: start,
      end_date: end,
      metric_types: metrics,
      totals: all.summary_metrics ?? {},
      ...(withDaily ? { daily: daily(all) } : {}),
    };
  }

  const pins: Row[] = [];
  for (const id of pinIds) {
    let data: Row;
    try {
      data = (await ctx.request({ method: "GET", path: `/pins/${id}/analytics`, query })).data ?? {};
    } catch (e: any) {
      const status = Number(e?.status ?? 0);
      if (status === 404 || status === 403) {
        // Een pin van iemand anders of een verwijderde pin: melden en doorgaan met de rest.
        pins.push({ pin_id: id, error: status === 404 ? "not_found" : "not_allowed", totals: null });
        continue;
      }
      rethrow(ctx, e, `Pin ${id}`);
    }
    const all = data!.all ?? {};
    pins.push({
      pin_id: id,
      totals: all.summary_metrics ?? {},
      ...(all.lifetime_metrics ? { lifetime: all.lifetime_metrics } : {}),
      ...(withDaily ? { daily: daily(all) } : {}),
    });
  }
  return { scope, start_date: start, end_date: end, metric_types: metrics, pins };
}
