/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { SearchOverlay } from "./pickers/SearchOverlay";
import { DocxPreview } from "./preview/DocxPreview";
import { XlsxPreview } from "./preview/XlsxPreview";
import { PptxPreview } from "./preview/PptxPreview";

export function apply(ctx: UiRuntimeContext): () => void {
   
  const disposeOverlay = ctx.slots.register(
    { name: "shell.overlay", kind: "list", scope: "root", id: "search", registrant: "@ninide/ui-workbench" },
    SearchOverlay as never
  );

  const disposeNamed = ctx.slots.register(
    { name: "overlay.search", kind: "single", scope: "root", registrant: "@ninide/ui-workbench" },
    SearchOverlay as never
  );

  const disposeDocx = ctx.slots.register(
    { name: "workbench.preview.docx", kind: "single", scope: "root", registrant: "@ninide/ui-workbench" },
    DocxPreview as never
  );
  const disposeXlsx = ctx.slots.register(
    { name: "workbench.preview.xlsx", kind: "single", scope: "root", registrant: "@ninide/ui-workbench" },
    XlsxPreview as never
  );
  const disposePptx = ctx.slots.register(
    { name: "workbench.preview.pptx", kind: "single", scope: "root", registrant: "@ninide/ui-workbench" },
    PptxPreview as never
  );
  return () => {
    disposeNamed();
    disposeOverlay();
    disposeDocx();
    disposeXlsx();
    disposePptx();
  };
}
