/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import prettyBytes from "pretty-bytes";
import { formatDistanceToNowStrict } from "date-fns";

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "-";
  return prettyBytes(bytes, { maximumFractionDigits: bytes >= 1024 * 1024 * 1024 ? 2 : 1 });
}

export type FileType =
  | "folder"
  | "document"
  | "markdown"
  | "spreadsheet"
  | "presentation"
  | "pdf"
  | "image"
  | "video"
  | "audio"
  | "website"
  | "code"
  | "other";

export function inferFileTypeFromExt(
  extOrName: string,
  isFolder?: boolean,
): FileType {
  if (isFolder) return "folder";
  let ext = extOrName.toLowerCase();
  if (ext.includes(".")) {
    const dot = ext.lastIndexOf(".");
    ext = dot > 0 ? ext.slice(dot + 1) : "";
  }
  if (["doc", "docx", "txt", "rtf"].includes(ext)) return "document";
  if (["xls", "xlsx", "csv"].includes(ext)) return "spreadsheet";
  if (["ppt", "pptx", "key"].includes(ext)) return "presentation";
  if (ext === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext))
    return "image";
  if (["mp4", "mov", "avi", "mkv", "webm"].includes(ext)) return "video";
  if (["mp3", "wav", "flac", "aac", "m4a"].includes(ext)) return "audio";
  if (["md", "markdown"].includes(ext)) return "markdown";
  if (["html", "htm"].includes(ext)) return "website";
  if (
    [
      "ts", "tsx", "js", "jsx", "py", "go", "java", "c", "cpp", "h", "rs",
      "rb", "swift", "kt", "json", "yaml", "yml", "toml", "sh", "bat",
    ].includes(ext)
  )
    return "code";
  return "other";
}

export function relativeTime(ts: number): string {
  if (!ts) return "—";
  const diff = Date.now() - ts;
  if (diff >= 0 && diff < 60_000) return "just now";
  return formatDistanceToNowStrict(ts, { addSuffix: true });
}

export interface LocalFileItem {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modifiedAt: number;
  type: FileType;

  content?: string;
  scope?: "global" | "workspace";
}
