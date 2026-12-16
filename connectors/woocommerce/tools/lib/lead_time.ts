export const CHOICES = new Set(["2-5d", "1-2w", "2-3w", "3-4w", "4-5w"]);

export function leadTime(data: { choice?: string | null; label?: string } | null, ctx: any) {
  if (!data || (data.choice !== null && !CHOICES.has(data.choice ?? "")) || typeof data.label !== "string") {
    ctx.fail("source_error", "Invalid lead time returned by WooCommerce.");
  }
  return { choice: data?.choice, label: data?.label };
}
