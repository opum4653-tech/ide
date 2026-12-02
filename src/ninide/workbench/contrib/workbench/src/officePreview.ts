/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type OfficePreviewKind = "docx" | "xlsx" | "pptx";

const EXTENSION_MAP: Record<string, OfficePreviewKind> = {
   
  docx: "docx",
  docm: "docx",
  dotx: "docx",
  dotm: "docx",
   
  xlsx: "xlsx",
  xlsm: "xlsx",
  xltx: "xlsx",
  xltm: "xlsx",
   
  pptx: "pptx",
  pptm: "pptx",
  ppsx: "pptx",
  ppsm: "pptx",
  potx: "pptx",
  potm: "pptx",
};

function stripQueryAndHash(value: string): string {
  let cut = value.length;
  const query = value.indexOf("?");
  if (query !== -1 && query < cut) cut = query;
  const hash = value.indexOf("#");
  if (hash !== -1 && hash < cut) cut = hash;
  return value.slice(0, cut);
}

export function pickOfficePreviewKind(filename: string): OfficePreviewKind | null {
  if (typeof filename !== "string" || filename.length === 0) return null;
  const cleaned = stripQueryAndHash(filename).replace(/\\/g, "/");
  const lastSlash = cleaned.lastIndexOf("/");
  const basename = cleaned.slice(lastSlash + 1);
  const dot = basename.lastIndexOf(".");
   
  if (dot <= 0 || dot === basename.length - 1) return null;
  const ext = basename.slice(dot + 1).toLowerCase();
  return EXTENSION_MAP[ext] ?? null;
}

export function officePreviewKindLabel(kind: OfficePreviewKind): string {
  switch (kind) {
    case "docx":
      return "Word";
    case "xlsx":
      return "Excel";
    case "pptx":
      return "PowerPoint";
    default:
      return "Office";
  }
}

function utf8Bytes(value: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(value);
  }
   
  const bytes = new Uint8Array(value.length);
  for (let i = 0; i < value.length; i += 1) bytes[i] = value.charCodeAt(i) & 0xff;
  return bytes;
}

export function decodeDataUrl(content: string): Uint8Array {
  const raw = typeof content === "string" ? content : "";
  let payload = raw;
  let isBase64 = true;
  if (raw.startsWith("data:")) {
    const comma = raw.indexOf(",");
    if (comma !== -1) {
      const meta = raw.slice("data:".length, comma);
      payload = raw.slice(comma + 1);
      isBase64 = /;base64/i.test(meta);
    }
  }
  if (!isBase64) {
    return utf8Bytes(decodeURIComponent(payload));
  }
   
  const binary = atob(payload.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
