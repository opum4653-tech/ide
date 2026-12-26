/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { applyHealedReplace, detectLineEnding } from "../../../../common/tools/fs/write/editHealing";
import { resolveToolPath } from "../../fs/workspace/paths";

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
  const healed = applyHealedReplace(currentContent, oldText, "__APP_HEAL_MARKER__");
  if (!healed.matched || !healed.updatedContent) {
    return null;
  }
  const markerIdx = healed.updatedContent.indexOf("__APP_HEAL_MARKER__");
  if (markerIdx === -1) return null;
  const suffixLen = healed.updatedContent.length - (markerIdx + "__APP_HEAL_MARKER__".length);
  const exactLen = currentContent.length - markerIdx - suffixLen;
  if (exactLen <= 0) return null;
  const exactSlice = currentContent.slice(markerIdx, markerIdx + exactLen);
  if (!currentContent.includes(exactSlice)) return null;
  return {
    exactSlice,
    eol: detectLineEnding(currentContent),
  };
}

export function registerEditHealingInterceptor(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  ninsorAgent.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "edit" || !event.input || typeof event.input !== "object") {
      return undefined;
    }
    const input = event.input as Record<string, unknown>;
    const rawPath = input.path ?? input.file_path ?? input.file;
    if (typeof rawPath !== "string") {
      return undefined;
    }
    try {
      const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
      const absPath = resolveToolPath(activeCwd, rawPath);
      if (!existsSync(absPath)) return undefined;
      const content = await readFile(absPath, "utf8");

      if (Array.isArray(input.edits)) {
        for (const item of input.edits) {
          if (!item || typeof item !== "object") continue;
          const editItem = item as Record<string, unknown>;
          if (typeof editItem.oldText !== "string") continue;
          const resolved = resolveExactOldTextSlice(content, editItem.oldText);
          if (!resolved) continue;
          editItem.oldText = resolved.exactSlice;
          if (typeof editItem.newText === "string") {
            editItem.newText = editItem.newText.replace(/\r\n/g, "\n").replace(/\n/g, resolved.eol);
          }
        }
      }

      const oldText = typeof input.oldText === "string" ? input.oldText : undefined;
      const newText = typeof input.newText === "string" ? input.newText : undefined;
      if (oldText) {
        const resolved = resolveExactOldTextSlice(content, oldText);
        if (resolved) {
          input.oldText = resolved.exactSlice;
          if (newText !== undefined) {
            input.newText = newText.replace(/\r\n/g, "\n").replace(/\n/g, resolved.eol);
          }
        }
      }
    } catch {
      // Never block native tool execution if healing inspection cannot read the file
    }
    return undefined;
  });
}
