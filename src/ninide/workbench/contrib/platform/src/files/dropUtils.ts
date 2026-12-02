/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const DEFAULT_ALLOWED_EXTS: string[] = [];

export const CODE_DOC_EXTS = [
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".json", ".toml", ".yaml", ".yml", ".xml", ".csv",
  ".md", ".txt", ".rst",
  ".py", ".rs", ".go", ".java", ".kt", ".c", ".h", ".cpp", ".hpp", ".cs",
  ".rb", ".php", ".swift", ".sh", ".bash", ".ps1",
  ".html", ".css", ".scss", ".less",
  ".sql", ".proto",
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp",
  ".zip", ".tar", ".gz",
];

export type DragDropEvent =
  | { type: "enter"; paths: string[]; position: { x: number; y: number } }
  | { type: "over"; position: { x: number; y: number } }
  | { type: "drop"; paths: string[]; position: { x: number; y: number } }
  | { type: "leave" };

export type DropEvent = Extract<DragDropEvent, { type: "drop" }>;

export function extOf(path: string): string {
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const base = slash >= 0 ? path.slice(slash + 1) : path;
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

export function basenameOf(path: string): string {
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return slash >= 0 ? path.slice(slash + 1) : path;
}

export function collectDroppedPaths(
  paths: string[] | undefined | null,
  allowedExts: string[] = DEFAULT_ALLOWED_EXTS,
): string[] {
  if (!paths || paths.length === 0) return [];
  const extSet = allowedExts.length > 0 ? new Set(allowedExts) : null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of paths) {
    const p = (raw ?? "").trim();
    if (!p) continue;
     
    if (p.endsWith("/") || p.endsWith("\\")) continue;
    if (seen.has(p)) continue;
    if (extSet && !extSet.has(extOf(p))) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

export function mergeAttachments(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing);
  const out = [...existing];
  for (const p of incoming) {
    if (!seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  }
  return out;
}

export function isDragHovering(event: DragDropEvent): boolean {
  return event.type === "enter" || event.type === "over";
}

export function isDragDrop(event: DragDropEvent): event is DropEvent {
  return event.type === "drop";
}
