/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import type * as TS from "typescript";
import { getAgentRuntimeConfig } from "../../../host/core/agentRuntimeConfig";
import { createWorkspaceTsContext } from "../../ast/symbols/program";
import { getWorkingMemorySnapshot } from "../../../../../../code/electronMain/host/context/sessionTracker";

const FORMATTABLE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|scss|md|html)$/i;
const TS_FORMATTABLE_EXT_RE = /\.(ts|tsx|js|jsx|mjs|cjs)$/i;

function applyTsTextChanges(original: string, changes: ReadonlyArray<TS.TextChange>): string {
  const sorted = [...changes].sort((a, b) => b.span.start - a.span.start);
  let text = original;
  for (const ch of sorted) {
    text = text.slice(0, ch.span.start) + ch.newText + text.slice(ch.span.start + ch.span.length);
  }
  return text;
}

/** Formats files modified by the current agent turn using Prettier (when available) or TypeScript formatting. */
export async function formatModifiedFile(baseCwd: string, filePath: string): Promise<boolean> {
  const absFile = resolve(baseCwd, filePath);
  if (!FORMATTABLE_EXT_RE.test(extname(absFile)) || !existsSync(absFile)) return false;
  const original = await readFile(absFile, "utf8").catch(() => null);
  if (original === null) return false;
  try {
    const req = createRequire(join(baseCwd, "package.json"));
    const prettier = req("prettier") as {
      resolveConfig: (f: string) => Promise<Record<string, unknown> | null>;
      format: (src: string, opts: Record<string, unknown>) => Promise<string>;
    };
    const cfg = (await prettier.resolveConfig(absFile)) ?? {};
    const formatted = await prettier.format(original, { ...cfg, filepath: absFile });
    if (formatted !== original) {
      await writeFile(absFile, formatted, "utf8");
      return true;
    }
    return false;
  } catch {
    if (!TS_FORMATTABLE_EXT_RE.test(extname(absFile))) return false;
    try {
      const { ts, service } = createWorkspaceTsContext(baseCwd, absFile);
      const edits = service.getFormattingEditsForDocument(absFile, ts.getDefaultFormatCodeSettings());
      const formatted = applyTsTextChanges(original, edits);
      if (formatted !== original) {
        await writeFile(absFile, formatted, "utf8");
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }
}

export function registerAutoFormat(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  ninsorAgent.on("agent_end", async (_event, ctx) => {
    if (!getAgentRuntimeConfig().autoFormatOnFinish) return;
    const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
    const snap = getWorkingMemorySnapshot(activeCwd);
    const files = snap.editedFiles.slice(0, 24);
    const concurrency = 4;
    for (let i = 0; i < files.length; i += concurrency) {
      await Promise.all(
        files.slice(i, i + concurrency).map((f) => formatModifiedFile(activeCwd, f).catch(() => false)),
      );
    }
  });
}
