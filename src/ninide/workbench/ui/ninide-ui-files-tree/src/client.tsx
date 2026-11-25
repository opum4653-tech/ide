 











import type { UiRuntimeContext } from "@ninide/ui-slots";
import { LazyFileTree } from "./components/LazyFileTree";

export function apply(ctx: UiRuntimeContext): () => void {
  const dispose = ctx.slots.register(
    {
      name: "files.tree",
      kind: "single",
      scope: "session-maybe",
      registrant: "@ninide/ui-files-tree",
    },
    LazyFileTree as never,
  );
  return dispose;
}
