 







import type { UiRuntimeContext } from "@ninide/ui-slots";
import { StatusBar } from "./StatusBar";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposeStatusBar = ctx.slots.register(
    { name: "shell.statusbar", kind: "single", scope: "root", registrant: "@ninide/ui-shell" },
    StatusBar as never
  );
  return () => {
    disposeStatusBar();
  };
}
