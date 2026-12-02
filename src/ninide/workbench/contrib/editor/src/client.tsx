/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { TiptapEditor } from "./components/TiptapEditor";
import { DraftEditor } from "./components/DraftEditor";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposeBody = ctx.slots.register(
    {
      name: "editor.body",
      kind: "single",
      scope: "session-maybe",
      registrant: "@ninide/ui-editor",
    },
    TiptapEditor as never,
  );

  const disposeDraft = ctx.slots.register(
    {
      name: "editor.draft",
      kind: "single",
      scope: "root",
      registrant: "@ninide/ui-editor",
    },
    DraftEditor as never,
  );
  return () => {
    disposeBody();
    disposeDraft();
  };
}
