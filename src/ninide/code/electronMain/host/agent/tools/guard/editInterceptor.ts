/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { applyHealedReplace, detectLineEnding } from "../fs/editHealing";
import { resolveToolPath } from "../fs/paths";

/**
 * Finds the exact slice inside `currentContent` that corresponds to `oldText` when
 * EOL (`\r\n` vs `\n`) or trailing spaces differ, so Pi's native `edit` tool succeeds
 * on the first attempt without an LLM roundtrip.
 */
export function resolveExactOldTextSlice(currentContent: string, oldText: string): {
  exactSlice: string;
  eol: "\r\n" | "\n";
} | null {
  if (!oldText) return null;
  if (currentContent.includes(oldText)) {
    return null;
  }
  const healed = applyHealedReplace(currentContent, oldText, "__NINIDE_HEAL_MARKER__");
  if (!healed.matched || !healed.updatedContent) {
    return null;
  }
  const markerIdx = healed.updatedContent.indexOf("__NINIDE_HEAL_MARKER__");
  if (markerIdx === -1) return null;
  const suffixLen = healed.updatedContent.length - (markerIdx + "__NINIDE_HEAL_MARKER__".length);
  const exactLen = currentContent.length - markerIdx - suffixLen;
  if (exactLen <= 0) return null;
  const exactSlice = currentContent.slice(markerIdx, markerIdx + exactLen);
  if (!currentContent.includes(exactSlice)) return null;
  return {
    exactSlice,
    eol: detectLineEnding(currentContent),
  };
}

export function registerEditHealingInterceptor(pi: ExtensionAPI, baseCwd: string): void {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "edit" || !event.input || typeof event.input !== "object") {
      return undefined;
    }
    const input = event.input as Record<string, unknown>;
    const rawPath = input.path ?? input.file_path ?? input.file;
    const oldText = typeof input.oldText === "string" ? input.oldText : undefined;
    const newText = typeof input.newText === "string" ? input.newText : undefined;
    if (typeof rawPath !== "string" || !oldText) {
      return undefined;
    }
    try {
      const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
      const absPath = resolveToolPath(activeCwd, rawPath);
      if (!existsSync(absPath)) return undefined;
      const content = await readFile(absPath, "utf8");
      const resolved = resolveExactOldTextSlice(content, oldText);
      if (!resolved) return undefined;
      input.oldText = resolved.exactSlice;
      if (newText !== undefined) {
        input.newText = newText.replace(/\r\n/g, "\n").replace(/\n/g, resolved.eol);
      }
    } catch {
      // Never block native tool execution if healing inspection cannot read the file
    }
    return undefined;
  });
}
