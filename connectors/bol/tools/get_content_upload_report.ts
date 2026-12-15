import { V10, boolOf, rethrow, type Row } from "./lib/bol";

const UPLOAD_ID = /^[0-9A-Za-z-]{1,64}$/;

function valuesOf(list: unknown): string[] {
  return (Array.isArray(list) ? list : []).map((v: Row) => (v?.unitId ? `${v.value} ${v.unitId}` : String(v?.value ?? "")));
}

/**
 * Het uploadrapport van productcontent (GET /retailer/content/upload-report/{upload-id}): per
 * attribuut en per foto of document of bol het heeft gepubliceerd of geweigerd, en waarom.
 * De upload_id is de entityId van get_process_status zodra die SUCCESS is. bol maakt het rapport
 * pas als de verwerking loopt (reken op ongeveer een uur) en bewaart het 28 dagen; 404 betekent
 * dus: nog niet klaar, of te oud.
 */
export default async function getContentUploadReport(args: Row, ctx: any) {
  const id = String(args.upload_id ?? "").trim();
  if (!UPLOAD_ID.test(id)) ctx.fail("invalid_input", "upload_id must be the entityId from get_process_status (status SUCCESS) of the content submission");
  const onlyProblems = boolOf(ctx, args.only_problems, "only_problems") ?? false;
  let d: Row;
  try {
    const res = await ctx.request({ method: "GET", path: `/retailer/content/upload-report/${id}`, headers: { accept: V10 } });
    d = (res?.data ?? {}) as Row;
  } catch (e: any) {
    if (Number(e?.status) === 404) {
      ctx.fail("not_found", "bol has no upload report with this upload_id (yet). bol creates it while processing, usually within an hour after get_process_status shows SUCCESS, and keeps it 28 days. Check the upload_id (the entityId of the process status) and try again later");
    }
    rethrow(ctx, e);
  }

  const counts = { published: 0, declined: 0, in_progress: 0 };
  const tally = (s: unknown) => {
    if (s === "PUBLISHED") counts.published++;
    else if (s === "DECLINED") counts.declined++;
    else counts.in_progress++;
  };
  const attributes = (Array.isArray(d.attributes) ? d.attributes : []).map((a: Row) => {
    tally(a.status);
    return { id: a.id ?? null, values: valuesOf(a.values), status: a.status ?? null, sub_status: a.subStatus ?? null, reason: a.subStatusDescription ?? null };
  });
  const assets = (Array.isArray(d.assets) ? d.assets : []).map((a: Row) => {
    tally(a.status);
    return { url: a.url ?? null, labels: Array.isArray(a.labels) ? a.labels : [], status: a.status ?? null, sub_status: a.subStatus ?? null, reason: a.subStatusDescription ?? null };
  });
  const keep = (r: Row) => !onlyProblems || r.status !== "PUBLISHED";
  return {
    upload_id: d.uploadId ?? id,
    language: d.language ?? null,
    status: d.status ?? null,
    complete: d.status === "COMPLETED",
    counts,
    attributes: attributes.filter(keep),
    assets: assets.filter(keep),
  };
}
