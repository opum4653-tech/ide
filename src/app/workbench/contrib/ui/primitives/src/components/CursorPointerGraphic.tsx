/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CSSProperties } from "react";
import {
  getComputerUseCursorTheme,
  type ComputerUseCursorThemeId,
} from "@app/platformAgent/common";

export interface CursorPointerGraphicProps {
  themeId?: ComputerUseCursorThemeId | string | null;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

export function CursorPointerGraphic({
  themeId,
  size,
  className,
  style,
}: CursorPointerGraphicProps) {
  const theme = getComputerUseCursorTheme(themeId);
  const scale = size ? size / Math.max(theme.width, theme.height) : 1;
  const width = Math.round(theme.width * scale);
  const height = Math.round(theme.height * scale);

  return (
    <svg
      width={width}
      height={height}
      viewBox={theme.viewBox}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
      style={style}
    >
      {theme.shapes.map((shape, idx) =>
        shape.kind === "circle" ? (
          <circle
            key={idx}
            cx={shape.cx}
            cy={shape.cy}
            r={shape.r}
            fill={shape.fill ?? "none"}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
          />
        ) : (
          <path
            key={idx}
            d={shape.d}
            fill={shape.fill ?? "none"}
            stroke={shape.stroke}
            strokeWidth={shape.strokeWidth}
            strokeLinecap={shape.strokeLinecap}
            strokeLinejoin={shape.strokeLinejoin}
          />
        ),
      )}
    </svg>
  );
}
