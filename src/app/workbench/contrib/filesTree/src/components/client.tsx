/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@app/ui-slots";
import { LazyFileTree } from "./LazyFileTree";

export function apply(ctx: UiRuntimeContext): () => void {
  const dispose = ctx.slots.register(
    {
      name: "files.tree",
      kind: "single",
      scope: "session-maybe",
      registrant: "@app/ui-files-tree",
    },
    LazyFileTree as never,
  );
  return dispose;
}
