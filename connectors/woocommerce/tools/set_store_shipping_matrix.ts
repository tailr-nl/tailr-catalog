import { matrixResult, route } from "./lib/store_shipping_matrix";

type Args = {
  command: "stage" | "activate" | "deactivate";
  configuration?: { revision?: number };
  expectedActiveRevision?: number | null;
};

export default async function setStoreShippingMatrix(args: Args, ctx: any) {
  const { command, configuration, expectedActiveRevision = null } = args;
  if (!["stage", "activate", "deactivate"].includes(command)) {
    ctx.fail("invalid_input", "Choose stage, activate or deactivate.");
  }
  if (command !== "deactivate" && (!Number.isSafeInteger(configuration?.revision) || Number(configuration?.revision) < 1)) {
    ctx.fail("invalid_input", "A shipping matrix with a valid revision is required.");
  }
  if (command === "deactivate" && expectedActiveRevision !== null &&
      (!Number.isSafeInteger(expectedActiveRevision) || Number(expectedActiveRevision) < 1)) {
    ctx.fail("invalid_input", "A valid expected active revision is required.");
  }

  const body = command === "deactivate" ? { command, expectedActiveRevision } : { command, configuration };
  const result = matrixResult((await ctx.request({ method: "POST", path: route, body })).data, ctx);
  const target = command === "stage" ? result.staged : result.active;
  if (command === "deactivate" ? target !== null : target?.revision !== configuration?.revision) {
    ctx.fail("source_error", "WooCommerce did not confirm the requested shipping matrix revision.");
  }
  return result;
}
