 
















import type { UiRuntimeContext } from "@ninide/ui-slots";
import { AboutDialog } from "./AboutDialog";
import { CasdoorSignInDialog } from "./CasdoorSignInDialog";
import { FolderTrustDialog } from "./FolderTrustDialog";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers: Array<() => void> = [];

  disposers.push(
    ctx.slots.register(
      { name: "shell.overlay", kind: "list", scope: "root", id: "about", registrant: "@ninide/ui-dialogs/about" },
      AboutDialog as never
    )
  );
  disposers.push(
    ctx.slots.register(
      { name: "overlay.about", kind: "single", scope: "root", registrant: "@ninide/ui-dialogs/about" },
      AboutDialog as never
    )
  );

  disposers.push(
    ctx.slots.register(
      { name: "shell.overlay", kind: "list", scope: "root", id: "sign-in", registrant: "@ninide/ui-dialogs/sign-in" },
      CasdoorSignInDialog as never
    )
  );
  disposers.push(
    ctx.slots.register(
      { name: "overlay.sign-in", kind: "single", scope: "root", registrant: "@ninide/ui-dialogs/sign-in" },
      CasdoorSignInDialog as never
    )
  );

  disposers.push(
    ctx.slots.register(
      { name: "shell.overlay", kind: "list", scope: "root", id: "folder-trust", registrant: "@ninide/ui-dialogs/folder-trust" },
      FolderTrustDialog as never
    )
  );
  disposers.push(
    ctx.slots.register(
      { name: "overlay.folder-trust", kind: "single", scope: "root", registrant: "@ninide/ui-dialogs/folder-trust" },
      FolderTrustDialog as never
    )
  );

  return () => { for (let i = disposers.length - 1; i >= 0; i--) disposers[i](); };
}
