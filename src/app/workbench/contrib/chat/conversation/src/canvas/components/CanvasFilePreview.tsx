/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CanvasTab } from "@app/state/canvasStore";
import { WorkbenchWatermark } from "@app/primitives";
import { useT } from "@app/locale/client";

export interface CanvasFilePreviewProps {
  tab: CanvasTab;
}

export function CanvasFilePreview({ tab }: CanvasFilePreviewProps) {
  const fileMissing = useT("conversation.canvas.fileMissing");
  if (!tab.sourcePath) {
    return (
      <div className="canvas-panel__empty" data-testid="canvas-file-empty">
        <WorkbenchWatermark surface="panel" compact subtitle={fileMissing} />
      </div>
    );
  }
  if (tab.kind === "code") {
    return (
      <pre className="canvas-file__code" data-testid="canvas-file-code">
        {tab.content ?? ""}
      </pre>
    );
  }

  return tab.kind === "image" ? (
    <img
      className="canvas-file__image"
      data-testid="canvas-file-image"
      alt={tab.title}
      src={`file://${tab.sourcePath}`}
    />
  ) : (
    <embed
      className="canvas-file__pdf"
      data-testid="canvas-file-pdf"
      type="application/pdf"
      src={`file://${tab.sourcePath}`}
    />
  );
}

export default CanvasFilePreview;
