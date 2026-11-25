 






import type { UiRuntimeContext } from "@ninide/ui-slots";
import { ExpertsTab } from "./experts/ExpertsTab";

export function apply(ctx: UiRuntimeContext): () => void {
  const dispose = ctx.slots.register(
    { name: "placeholder.experts", kind: "single", scope: "root", registrant: "@ninide/ui-experts" },
    ExpertsTab as never
  );
  return dispose;
}
