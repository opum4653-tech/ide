/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import JSON5 from "json5";
import { jsonrepair } from "jsonrepair";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, join, relative } from "node:path";
import { aiTrackingDir, getAiTrackingStore } from "@app/storage";
import { product } from "@app/product";
import { registerGuardedTool } from "../../common/toolSafety";
import { recordFileEdit } from "../../../../../../code/electronMain/host/context/sessionTracker";
import { applyHealedReplace } from "../../../../common/tools/fs/write/editHealing";
import { getLearnedPreferredEditTool, recordModelEditOutcome } from "../../../../common/tools/fs/write/editLearning";
import { withMultiFileWriteLocks } from "../workspace/fileWriteQueue";
import { getAgentScratchRoot } from "../workspace/scratchWorkspace";
import { isWithinRoot, resolveActiveCwd, resolveToolPath } from "../workspace/paths";

export interface EditHunk {
  path: string;
  oldText: string;
  newText: string;
  expectedReplacements?: number;
}

interface EditStats {
  success: number;
  failure: number;
}

const modelEditStats = new Map<string, Map<string, EditStats>>();
let statsLoaded = false;

function statsFilePath(): string {
  return join(aiTrackingDir(), "editToolStats.json");
}

function ensureStatsLoaded(): void {
  if (statsLoaded) return;
  statsLoaded = true;
  try {
    const file = statsFilePath();
    if (!existsSync(file)) return;
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, Record<string, EditStats>>;
    for (const [family, byTool] of Object.entries(raw)) {
      if (!byTool || typeof byTool !== "object") continue;
      const inner = new Map<string, EditStats>();
      for (const [toolName, st] of Object.entries(byTool)) {
        if (st && typeof st.success === "number" && typeof st.failure === "number") {
          inner.set(toolName, { success: st.success, failure: st.failure });
        }
      }
      modelEditStats.set(family, inner);
    }
  } catch {
    // Ignore corrupted or unreachable stats cache
  }
}

function persistEditStats(): void {
  try {
    const file = statsFilePath();
    mkdirSync(dirname(file), { recursive: true });
    const serializable: Record<string, Record<string, EditStats>> = {};
    for (const [family, byTool] of modelEditStats.entries()) {
      serializable[family] = Object.fromEntries(byTool.entries());
    }
    writeFileSync(file, JSON.stringify(serializable, null, 2), "utf8");
  } catch {
    // Ignore non-writable home directory (e.g. sandboxed test runs)
  }
}

export function recordEditToolOutcome(modelFamily: string, toolName: string, ok: boolean): void {
  ensureStatsLoaded();
  try {
    getAiTrackingStore().recordEditOutcome(modelFamily, toolName, ok);
  } catch {
    // non-fatal if sqlite store unavailable
  }
  const family = modelFamily || "default";
  let byTool = modelEditStats.get(family);
  if (!byTool) {
    byTool = new Map<string, EditStats>();
    modelEditStats.set(family, byTool);
  }
  const entry = byTool.get(toolName) ?? { success: 0, failure: 0 };
  if (ok) entry.success += 1;
  else entry.failure += 1;
  byTool.set(toolName, entry);
  persistEditStats();
}

/**
 * Mirrors Copilot Chat `editToolLearningService`: steers prompts toward the edit tool
 * that has demonstrated higher reliability for the active model family.
 */
export function getPreferredEditGuidance(modelFamily: string): string {
  const learnedFallback = getLearnedPreferredEditTool(modelFamily || "default");
  if (learnedFallback) {
    return `Recent edit telemetry for this model favors \`${learnedFallback}\`; prefer \`${learnedFallback}\` cleanly to avoid repeated patch failures.`;
  }
  ensureStatsLoaded();
  const byTool = modelEditStats.get(modelFamily || "default");
  if (!byTool) {
    return "Prefer `multiEdit` when applying multiple non-overlapping replacements across one or more files in a single atomic operation.";
  }
  const scored = [...byTool.entries()]
    .map(([name, st]) => ({
      name,
      total: st.success + st.failure,
      rate: st.success + st.failure > 0 ? st.success / (st.success + st.failure) : 0,
    }))
    .filter((x) => x.total >= 2)
    .sort((a, b) => b.rate - a.rate || b.total - a.total);
  if (scored.length === 0) {
    return "Prefer `multiEdit` when applying multiple non-overlapping replacements across one or more files in a single atomic operation.";
  }
  const top = scored[0]!;
  return `Empirical session telemetry shows \`${top.name}\` has ${(top.rate * 100).toFixed(0)}% reliability for this model family; prefer it over fallback patch tools.`;
}

export interface MultiEditDiffEntry {
  path: string;
  old: string;
  new: string;
  isNew: boolean;
}

export async function applyAtomicMultiEdit(
  baseCwd: string,
  hunks: readonly EditHunk[],
): Promise<{ modifiedFiles: string[]; strategies: string[]; diffs: MultiEditDiffEntry[] }> {
  if (!Array.isArray(hunks) || hunks.length === 0) {
    throw new Error("'edits' must be a non-empty array of { path, oldText, newText }.");
  }

  const targetPaths = hunks.map((h) => resolveToolPath(baseCwd, h.path));
  return withMultiFileWriteLocks(targetPaths, async () => {
    const originalBuffers = new Map<string, string>();
    const fileBuffers = new Map<string, string>();
    const strategies: string[] = [];

    for (let i = 0; i < hunks.length; i += 1) {
      const hunk = hunks[i]!;
      const absPath = targetPaths[i]!;
      if (!existsSync(absPath)) {
        throw new Error(`Edit #${i + 1}: file not found: ${absPath}`);
      }
      let content = fileBuffers.get(absPath);
      if (content === undefined) {
        content = await readFile(absPath, "utf8");
        originalBuffers.set(absPath, content);
      }
      const result = applyHealedReplace(
        content,
        hunk.oldText,
        hunk.newText,
        hunk.expectedReplacements ?? 1,
      );
      if (!result.matched || result.updatedContent === undefined) {
        if (result.ambiguous) {
          throw new Error(
            `Edit #${i + 1} in '${hunk.path}' matched ${result.occurrences} times. Include more surrounding lines in oldText so it matches uniquely.`,
          );
        }
        throw new Error(
          `Edit #${i + 1} in '${hunk.path}' did not match any text in the file. Read the target lines again before retrying.`,
        );
      }
      fileBuffers.set(absPath, result.updatedContent);
      strategies.push(`${hunk.path}:${result.strategy ?? "exact"}`);
    }

    const modifiedFiles: string[] = [];
    const diffs: MultiEditDiffEntry[] = [];
    for (const [absPath, nextContent] of fileBuffers.entries()) {
      const oldContent = originalBuffers.get(absPath) ?? "";
      await writeFile(absPath, nextContent, "utf8");
      const relNorm = relative(baseCwd, absPath).replace(/\\/g, "/");
      if (
        isWithinRoot(baseCwd, absPath) &&
        !isWithinRoot(getAgentScratchRoot(), absPath) &&
        !relNorm.startsWith(".app/") &&
        !relNorm.startsWith(".ninide/")
      ) {
        recordFileEdit(baseCwd, absPath);
      }
      modifiedFiles.push(absPath);
      diffs.push({
        path: absPath,
        old: oldContent,
        new: nextContent,
        isNew: false,
      });
    }
    return { modifiedFiles, strategies, diffs };
  });
}

function parseFlexibleJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    try {
      return JSON5.parse(trimmed);
    } catch {
      try {
        return JSON.parse(jsonrepair(trimmed));
      } catch {
        return undefined;
      }
    }
  }
}

function isSingleEditRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      ("oldText" in value || "newText" in value || "path" in value),
  );
}

/**
 * Normalizes LLM tool-call payloads BEFORE `@earendil-works/pi-schema` validation:
 * recovers stringified/malformed JSON objects/arrays (`jsonrepair` + `json5`),
 * single edit objects, and legacy top-level `{ path, oldText, newText }`.
 */
export function prepareMultiEditArguments(input: unknown): unknown {
  let obj: Record<string, unknown> | undefined;
  if (typeof input === "string") {
    const parsed = parseFlexibleJson(input);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      obj = { ...(parsed as Record<string, unknown>) };
    }
  } else if (input && typeof input === "object" && !Array.isArray(input)) {
    obj = { ...(input as Record<string, unknown>) };
  }
  if (!obj) return input;

  if (typeof obj.edits === "string") {
    const parsedEdits = parseFlexibleJson(obj.edits);
    if (Array.isArray(parsedEdits)) {
      obj.edits = parsedEdits;
    } else if (isSingleEditRecord(parsedEdits)) {
      obj.edits = [parsedEdits];
    }
  } else if (isSingleEditRecord(obj.edits)) {
    obj.edits = [obj.edits];
  }

  if (Array.isArray(obj.edits)) {
    obj.edits = obj.edits.map((item) => {
      if (typeof item === "string") {
        const parsedItem = parseFlexibleJson(item);
        if (parsedItem && typeof parsedItem === "object" && !Array.isArray(parsedItem)) {
          return parsedItem;
        }
      }
      return item;
    });
  } else if (typeof obj.path === "string" && typeof obj.oldText === "string" && typeof obj.newText === "string") {
    obj.edits = [{ path: obj.path, oldText: obj.oldText, newText: obj.newText }];
  }

  return obj;
}

export function registerMultiEditTool(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "multiEdit",
    label: "Atomic multi-file/multi-hunk edit",
    description:
      "Apply multiple non-overlapping string replacements across one or more files atomically with EOL/whitespace healing. All hunks validate before any write.",
    access: "write",
    executionMode: "parallel",
    constrainedSampling: { type: "json_schema", strict: "prefer" },
    prepareArguments: prepareMultiEditArguments,
    parameters: {
      type: "object",
      properties: {
        edits: {
          type: "array",
          description: "Ordered list of verbatim replacements to apply",
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "Target file path" },
              oldText: { type: "string", description: "Unique existing block with 3-5 context lines" },
              newText: { type: "string", description: "Replacement text" },
              expectedReplacements: { type: "number", description: "Expected number of occurrences to replace (default 1)" },
            },
            required: ["path", "oldText", "newText"],
          },
        },
      },
      required: ["edits"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const modelId = String((ctx as { model?: { id?: string } } | undefined)?.model?.id ?? "default");
      const prepared = prepareMultiEditArguments(params) as Record<string, unknown>;
      const rawEdits = Array.isArray(prepared.edits) ? prepared.edits : [];
      const hunks: EditHunk[] = rawEdits.map((item) => {
        const obj = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
        return {
          path: String(obj.path ?? ""),
          oldText: String(obj.oldText ?? ""),
          newText: String(obj.newText ?? ""),
          ...(typeof obj.expectedReplacements === "number" ? { expectedReplacements: obj.expectedReplacements } : {}),
        };
      });
      try {
        const activeCwd = resolveActiveCwd(baseCwd, ctx);
        const result = await applyAtomicMultiEdit(activeCwd, hunks);
        recordModelEditOutcome(modelId, "multiEdit", true);
        return {
          content: [
            {
              type: "text",
              text: `Applied ${hunks.length} edit(s) atomically across ${result.modifiedFiles.length} file(s): ${result.modifiedFiles.join(", ")}`,
            },
          ],
          details: { ok: true, ...result },
        };
      } catch (error) {
        recordModelEditOutcome(modelId, "multiEdit", false);
        throw error;
      }
    },
  });
}
