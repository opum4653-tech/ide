/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { Markdown } from "@ninide/ui-markdown";
import type { CanvasTab } from "@ninide/ui-state/canvas-store";
import { useT } from "@ninide/ui-locale/client";

export interface CanvasMarkdownEditorProps {
  tab: CanvasTab;
  onChange?(content: string): void;
}

export function CanvasMarkdownEditor({ tab, onChange }: CanvasMarkdownEditorProps) {
  const sourceLabel = useT("conversation.canvas.sourceLabel");
  const [draft, setDraft] = useState(tab.content ?? "");

  const lastCanvasId = useRef(tab.canvasId);
  useEffect(() => {
    if (lastCanvasId.current === tab.canvasId) return;
    lastCanvasId.current = tab.canvasId;
    setDraft(tab.content ?? "");
  }, [tab.canvasId, tab.content]);

  return (
    <div className="canvas-markdown" data-testid="canvas-markdown">
      <textarea
        className="canvas-markdown__source"
        data-testid="canvas-markdown-source"
        aria-label={sourceLabel}
        value={draft}
        spellCheck={false}
        onChange={(event) => {
          setDraft(event.target.value);
          onChange?.(event.target.value);
        }}
      />
      <div className="canvas-markdown__preview" data-testid="canvas-markdown-preview">
        <Markdown>{draft}</Markdown>
      </div>
    </div>
  );
}

export default CanvasMarkdownEditor;
