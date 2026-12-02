/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { CloudStoragePanel } from "./CloudStoragePanel";
import { KnowledgeBasePanel } from "./KnowledgeBasePanel";
import { MyFilesPanel } from "./MyFilesPanel";

const PANELS = [
  { name: "placeholder.cloud-storage", component: CloudStoragePanel as never },
  { name: "placeholder.knowledge-base", component: KnowledgeBasePanel as never },
  { name: "placeholder.my-files", component: MyFilesPanel as never },
];

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers = PANELS.map((p) =>
    ctx.slots.register(
      { name: p.name, kind: "single", scope: "root", registrant: "@ninide/ui-files" },
      p.component as never
    )
  );
  return () => { for (let i = disposers.length - 1; i >= 0; i--) disposers[i](); };
}
