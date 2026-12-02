/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function isPreviewableUrl(url: string): boolean {
  try {
    const u = new URL(url);
     
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
     
    const host = u.hostname.toLowerCase();
     
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]") return false;
    if (/^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export const PREVIEW_SANDBOX = [
  "allow-scripts",
  "allow-same-origin",
  "allow-forms",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
].join(" ");

export function normalizePreviewUrl(input: string): string | null {
  const trimmed = (input || "").trim();
  if (!trimmed) return null;
   
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }
   
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!isPreviewableUrl(withProto)) return null;
  try {
    const u = new URL(withProto);
    u.hash = "";  
    return u.toString();
  } catch {
    return null;
  }
}

export function previewTitle(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "Web Preview";
  }
}
