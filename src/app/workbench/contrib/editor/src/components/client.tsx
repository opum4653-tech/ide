/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@app/slots";
import { TiptapEditor } from "./TiptapEditor";
import { DraftEditor } from "./DraftEditor";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposeBody = ctx.slots.register(
    {
      name: "editor.body",
      kind: "single",
      scope: "session-maybe",
      registrant: "@app/editor",
    },
    TiptapEditor as never,
  );

  const disposeDraft = ctx.slots.register(
    {
      name: "editor.draft",
      kind: "single",
      scope: "root",
      registrant: "@app/editor",
    },
    DraftEditor as never,
  );
  return () => {
    disposeBody();
    disposeDraft();
  };
}
