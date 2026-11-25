 
import type { UiRuntimeContext } from "@ninide/ui-slots";
import { Sidebar } from "./Sidebar";

export function apply(ctx: UiRuntimeContext): () => void {
  const dispose = ctx.slots.register(
    { name: "sidebar", kind: "single", scope: "root", registrant: "@ninide/ui-sidebar" },
    Sidebar as never,
  );
  return dispose;
}
