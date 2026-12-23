/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { brainDir } from "@app/storage";
import type { BrainTaskNode } from "../../../../../src/app/platform/agent/common/brainTypes";

export type BrainDocumentName = "implementation_plan.md" | "task.md" | "walkthrough.md";

/**
 * Resolve the canonical per-session brain directory and ensure it exists.
 */
export function resolveSessionBrainDir(sessionId?: string): string {
  return brainDir(sessionId);
}

/**
 * Format structured DAG tasks as GitHub-flavored Markdown checklist.
 */
export function formatBrainTasksMarkdown(tasks: readonly BrainTaskNode[]): string {
  const completed = tasks.filter((t) => t.status === "completed").length;
  const header = `# Task Checklist (${completed}/${tasks.length} completed)\n\n`;
  if (tasks.length === 0) {
    return `${header}_No active tasks recorded._\n`;
  }
  const lines = tasks.map((task) => {
    const marker =
      task.status === "completed"
        ? "[x]"
        : task.status === "in_progress"
          ? "[/]"
          : "[ ]";
    const depSuffix = task.blockedBy.length > 0 ? ` *(blocked by: ${task.blockedBy.join(", ")})*` : "";
    return `- ${marker} ${task.content} <!-- id: ${task.id} -->${depSuffix}`;
  });
  return `${header}${lines.join("\n")}\n`;
}

/**
 * Persist a Markdown artifact inside the per-session brain directory.
 */
export async function writeBrainMarkdown(
  sessionId: string | undefined,
  fileName: BrainDocumentName | string,
  markdown: string,
): Promise<string> {
  const dir = resolve(brainDir(sessionId));
  await mkdir(dir, { recursive: true });
  const targetPath = resolve(dir, fileName);
  const rel = relative(dir, targetPath);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`Invalid brain artifact filename: ${fileName}`);
  }
  const body = markdown.endsWith("\n") ? markdown : `${markdown}\n`;
  await writeFile(targetPath, body, "utf8");
  return targetPath;
}

/**
 * Synchronously sync `task.md` when TaskGraph persists without blocking SQLite tests.
 */
export function syncBrainTaskMarkdown(sessionId: string | undefined, tasks: readonly BrainTaskNode[]): string | null {
  try {
    const dir = brainDir(sessionId);
    mkdirSync(dir, { recursive: true });
    const targetPath = join(dir, "task.md");
    writeFileSync(targetPath, formatBrainTasksMarkdown(tasks), "utf8");
    return targetPath;
  } catch {
    return null;
  }
}
