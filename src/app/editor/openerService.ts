/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@app/platform/electronApi";
import type { OpenEditorOptions } from "./editorResolver";
import { useWorkspaceTabsStore } from "./workspaceTabsController";

const SAFE_EXTERNAL_PROTOCOLS = new Set(["http:", "https:"]);

export function parseSafeExternalUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (!SAFE_EXTERNAL_PROTOCOLS.has(parsed.protocol)) return null;
    if (!parsed.hostname) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isSafeExternalUrl(raw: string): boolean {
  return parseSafeExternalUrl(raw) !== null;
}

function fileUriToPath(raw: string): string | null {
  if (!raw.toLowerCase().startsWith("file://")) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "file:") return null;
    const decoded = decodeURIComponent(url.pathname);
    if (url.hostname && url.hostname.toLowerCase() !== "localhost") {
      return `\\\\${url.hostname}${decoded.replace(/\//g, "\\")}`;
    }
    // Strip leading slash on Windows drive paths like /C:/foo/bar.
    return /^\/[a-zA-Z]:\//.test(decoded) ? decoded.slice(1) : decoded;
  } catch {
    return null;
  }
}

/**
 * VS Code IOpenerService-aligned resource opener:
 * - http/https URLs open safely via Electron preload IPC (`shell:open-external`).
 * - file:// URIs and workspace paths route through the unified editor resolver & tabs store.
 * - Rejects unsafe schemes (javascript:, data:, vbscript:, etc.).
 */
export async function openResource(
  target: string,
  options: OpenEditorOptions = {},
): Promise<boolean> {
  const trimmed = target.trim();
  if (!trimmed) return false;

  const external = parseSafeExternalUrl(trimmed);
  if (external) {
    await invoke("shell:open-external", { url: external.href });
    return true;
  }

  // Explicitly block non-http/https URI schemes such as javascript:, data:, vbscript:.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^[a-zA-Z]:[\\/]/.test(trimmed)) {
    const localFromFileUri = fileUriToPath(trimmed);
    if (!localFromFileUri) return false;
    await useWorkspaceTabsStore
      .getState()
      .openFile(localFromFileUri, options.cwd, options.line, options.endLine, {
        preview: options.pinned ? false : options.preview,
        overrideViewId: options.overrideViewId,
      });
    return true;
  }

  await useWorkspaceTabsStore
    .getState()
    .openFile(trimmed, options.cwd, options.line, options.endLine, {
      preview: options.pinned ? false : options.preview,
      overrideViewId: options.overrideViewId,
    });
  return true;
}
