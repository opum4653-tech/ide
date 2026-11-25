 





import type { UiRuntimeContext } from "@ninide/ui-slots";
import { Toast } from "./components/Toast";

export function apply(ctx: UiRuntimeContext): () => void {
  const dispose = ctx.slots.register(
    { name: "notifications", kind: "list", scope: "root", registrant: "@ninide/ui-primitives" },
    Toast as never
  );
  return dispose;
}
