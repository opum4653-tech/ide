/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Markdown } from "@app/ui-markdown";
import type { CanvasTab } from "@app/ui-state/canvas-store";

export interface CanvasMarkdownEditorProps {
  tab: CanvasTab;
  onChange?(content: string): void;
}

export function CanvasMarkdownEditor({ tab }: CanvasMarkdownEditorProps) {
  return (
    <div className="canvas-markdown" data-testid="canvas-markdown">
      <div className="canvas-markdown__preview" data-testid="canvas-markdown-preview">
        <Markdown complete documentMode>{tab.content ?? ""}</Markdown>
      </div>
    </div>
  );
}

export default CanvasMarkdownEditor;
