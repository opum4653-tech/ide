/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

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
