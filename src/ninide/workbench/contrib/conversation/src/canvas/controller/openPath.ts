/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCanvasStore, type CanvasTabKind } from "@ninide/ui-state/canvas-store";

const EXT_KIND: Record<string, CanvasTabKind> = {
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  html: "html",
  htm: "html",
  svg: "svg",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  pdf: "pdf",
};

export function isBinaryCanvasKind(kind: CanvasTabKind): boolean {
  return kind === "image" || kind === "pdf";
}

export function canvasKindForPath(path: string): CanvasTabKind {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return EXT_KIND[ext] ?? "code";
}

export function canvasTabIdForPath(path: string): string {
  return `file:${path}`;
}

export function canvasTitleForPath(path: string): string {
  const norm = path.replace(/\\/g, "/");
  return norm.slice(norm.lastIndexOf("/") + 1) || path;
}

export function openPathInCanvas(path: string, text?: string | null): void {
  const kind = canvasKindForPath(path);
  useCanvasStore.getState().openTab({
    canvasId: canvasTabIdForPath(path),
    kind,
    title: canvasTitleForPath(path),
    content: isBinaryCanvasKind(kind) ? undefined : (text ?? ""),
    sourcePath: path,
  });
}
