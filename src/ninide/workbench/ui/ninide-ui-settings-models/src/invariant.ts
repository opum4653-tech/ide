 







import type { Context } from "@ninide/cordis";

export const name = "ui-settings-models-invariant";
export const inject = ["invariants"] as const;

export async function apply(_ctx: Context): Promise<() => void> {
  return () => {};
}
