/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { normalizePreviewUrl } from "@ninide/platform/browser-preview";

export interface BrowserConsoleLogEntry {
  id: string;
  level: "log" | "warn" | "error";
  message: string;
  source?: string;
  line?: number;
  timestamp: string;
}

export function resolveBrowserInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const direct = normalizePreviewUrl(trimmed);
  if (direct) return direct;

  // Localhost / loopback with optional port and path
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/.*)?$/i.test(trimmed)) {
    return normalizePreviewUrl(`http://${trimmed}`) || "";
  }

  // Bare domain like example.com or docs.python.org/3/
  if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
    return normalizePreviewUrl(`https://${trimmed}`) || "";
  }

  // Otherwise treat as a search query
  return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
}

export function formatBrowserContextForAi(
  url: string,
  logs: readonly BrowserConsoleLogEntry[],
): string {
  const errorAndWarn = logs.filter((l) => l.level === "error" || l.level === "warn").slice(-15);
  const lines: string[] = [`[Browser Context: ${url || "about:blank"}]`];
  if (errorAndWarn.length > 0) {
    lines.push("Captured console issues:");
    for (const item of errorAndWarn) {
      const loc = item.source ? ` (${item.source}${item.line ? `:${item.line}` : ""})` : "";
      lines.push(`- [${item.level.toUpperCase()}] ${item.message}${loc}`);
    }
  } else {
    lines.push("No runtime console errors recorded on this page.");
  }
  lines.push("\nPlease inspect this browser state and help debug or update the app.");
  return lines.join("\n");
}
