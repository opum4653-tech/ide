/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo } from "react";

export type StreamingCaretTheme = "loose" | "reasoning";

export type StreamingCaretProps = {
   
  active: boolean;
   
  theme?: StreamingCaretTheme;
   
  markdownTheme?: StreamingCaretTheme;
   
  className?: string;
};

function StreamingCaretInner({ active, theme, markdownTheme, className }: StreamingCaretProps) {
  if (!active) return null;
  const resolved = (theme ?? markdownTheme ?? "loose") as StreamingCaretTheme;
  return (
    <span
      className={`streaming-caret streaming-caret--${resolved}${className ? " " + className : ""}`}
      aria-hidden="true"
      data-testid="streaming-caret"
    />
  );
}

export const StreamingCaret = memo(StreamingCaretInner);
