export const route = "/kph/landentarieven";

export function matrixResult(value: any, ctx: any) {
  if (
    !value || !Object.hasOwn(value, "staged") || !Object.hasOwn(value, "active") ||
    typeof value.verification?.canActivate !== "boolean" ||
    !Array.isArray(value.verification?.issues)
  ) {
    ctx.fail("source_error", "WooCommerce did not return a shipping matrix status.");
  }
  return value;
}
