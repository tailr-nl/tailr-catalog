import { getTask, num, serpAnswer, type Row } from "./lib/dataforseo";

/** Haalt de Google-resultaten van een geplaatste taak op. Gratis, tot 30 dagen na het plaatsen. */
export default async function collectTopResults(args: Row, ctx: any) {
  const { head, data, result } = await getTask(ctx, "/serp/google/organic/task_get/regular", args.task_id);
  const r: any = result[0] ?? {};
  const query = {
    keyword: data.keyword ?? r.keyword ?? null,
    location_code: num(data.location_code ?? r.location_code),
    language_code: data.language_code ?? r.language_code ?? null,
    device: data.device ?? null,
  };
  return { ...head, ...serpAnswer(query, num(data.depth) ?? 100, result) };
}
