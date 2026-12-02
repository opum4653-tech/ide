/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { LibraryPage } from "./LibraryPage";
import { LIBRARY_SECTIONS } from "../sections/controller";

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers: Array<() => void> = [
    ctx.slots.register(
      {
        name: "placeholder.library",
        kind: "single",
        scope: "root",
        registrant: "@ninide/ui-library",
      },
      LibraryPage as never,
    ),
  ];

  for (const Section of LIBRARY_SECTIONS) {
    disposers.push(
      ctx.slots.register(
        {
          name: "library.section",
          kind: "list",
          scope: "root",
          id: Section.librarySection.id,
          registrant: "@ninide/ui-library",
        },
        Section as never,
      ),
    );
  }

  return () => {
    for (let i = disposers.length - 1; i >= 0; i--) disposers[i]();
  };
}
