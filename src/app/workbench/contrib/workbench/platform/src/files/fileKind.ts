/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { extOf } from "./dropUtils";

export type PreviewKind =
  | "markdown"
  | "image"
  | "code"
  | "text"
  | "pdf"
  | "audio"
  | "video"
  | "docx"
  | "pptx"
  | "sheet"
  | "binary";

const IMAGE_EXTS = [
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".ico", ".avif", ".tif", ".tiff", ".jfif",
];
const MARKDOWN_EXTS = [".md", ".markdown", ".mdx"];
const CODE_EXTS = [
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
  ".json", ".py", ".rs", ".go", ".java", ".kt", ".c", ".h", ".cpp", ".hpp",
  ".cs", ".rb", ".php", ".swift", ".sh", ".bash", ".ps1",
  ".html", ".css", ".scss", ".less", ".sql", ".proto", ".yml", ".yaml", ".toml", ".xml",
];
const TEXT_EXTS = [".txt", ".rst", ".log", ".csv", ".env", ".ini", ".conf"];
const PDF_EXTS = [".pdf"];
const AUDIO_EXTS = [".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac"];
const VIDEO_EXTS = [".mp4", ".webm", ".mov", ".mkv", ".avi"];
const DOCX_EXTS = [".docx"];
const PPTX_EXTS = [".pptx"];
const SHEET_EXTS = [".xlsx", ".xls"];

const PREVIEW_MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".jfif": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".pdf": "application/pdf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
};

function inSet(ext: string, set: string[]): boolean {
  return set.includes(ext);
}

export function isSvgFile(filename: string): boolean {
  return extOf(filename) === ".svg";
}

export function isTextEditableKind(kind: PreviewKind): boolean {
  return kind === "markdown" || kind === "code" || kind === "text";
}

export function toSvgDataUrl(svgSource: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgSource)}`;
}

export function mimeTypeForPreview(filename: string): string {
  return PREVIEW_MIME_MAP[extOf(filename)] ?? "application/octet-stream";
}

export function toPreviewDataUrl(filename: string, base64: string): string {
  const clean = base64.trim();
  if (clean.startsWith("data:")) return clean;
  return `data:${mimeTypeForPreview(filename)};base64,${clean}`;
}

export function detectPreviewKind(filename: string): PreviewKind {
  const ext = extOf(filename);
  if (inSet(ext, MARKDOWN_EXTS)) return "markdown";
  if (inSet(ext, IMAGE_EXTS)) return "image";
  if (inSet(ext, CODE_EXTS)) return "code";
  if (inSet(ext, TEXT_EXTS)) return "text";
  if (inSet(ext, PDF_EXTS)) return "pdf";
  if (inSet(ext, AUDIO_EXTS)) return "audio";
  if (inSet(ext, VIDEO_EXTS)) return "video";
  if (inSet(ext, DOCX_EXTS)) return "docx";
  if (inSet(ext, PPTX_EXTS)) return "pptx";
  if (inSet(ext, SHEET_EXTS)) return "sheet";
  return "binary";
}

export function isLocallyRenderable(kind: PreviewKind): boolean {
  return (
    kind === "markdown" ||
    kind === "image" ||
    kind === "code" ||
    kind === "text" ||
    kind === "audio" ||
    kind === "video" ||
    kind === "pdf" ||
    kind === "docx" ||
    kind === "pptx" ||
    kind === "sheet"
  );
}

export function previewKindLabel(kind: PreviewKind): string {
  switch (kind) {
    case "markdown":
      return "Markdown";
    case "image":
      return "Image";
    case "code":
      return "Code";
    case "text":
      return "Text";
    case "pdf":
      return "PDF";
    case "audio":
      return "Audio";
    case "video":
      return "Video";
    case "docx":
      return "Word";
    case "pptx":
      return "PPT";
    case "sheet":
      return "Sheet";
    default:
      return "File";
  }
}

export function codeLanguage(filename: string): string {
  const ext = extOf(filename).slice(1);  
  const map: Record<string, string> = {
    ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx", mjs: "javascript",
    json: "json", py: "python", rs: "rust", go: "go", java: "java", kt: "kotlin",
    c: "c", h: "c", cpp: "cpp", hpp: "cpp", cs: "csharp", rb: "ruby", php: "php",
    swift: "swift", sh: "bash", bash: "bash", ps1: "powershell",
    html: "html", css: "css", scss: "scss", less: "less",
    md: "markdown", markdown: "markdown", mdx: "markdown",
    sql: "sql", proto: "protobuf", yml: "yaml", yaml: "yaml", toml: "toml", xml: "xml", svg: "xml",
  };
  return map[ext] ?? "text";
}
