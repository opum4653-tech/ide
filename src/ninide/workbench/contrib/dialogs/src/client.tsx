/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { CasdoorSignInDialog } from "./CasdoorSignInDialog";
import { FolderTrustDialog } from "./FolderTrustDialog";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers: Array<() => void> = [];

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
