 



import type { Context } from "@ninide/cordis";

export const name = "ui-runtime-invariant";
export const inject = ["invariants"] as const;

 





export async function apply(_ctx: Context): Promise<() => void> {
  return () => {};
}
