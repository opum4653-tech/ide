/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { TasksPanel } from "./TasksPanel";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposeOverlay = ctx.slots.register(
    { name: "shell.overlay", kind: "list", scope: "root", id: "tasks", registrant: "@ninide/ui-automation" },
    TasksPanel as never
  );
  const disposeNamed = ctx.slots.register(
    { name: "overlay.tasks", kind: "single", scope: "root", registrant: "@ninide/ui-automation" },
    TasksPanel as never
  );
  return () => { disposeNamed(); disposeOverlay(); };
}
