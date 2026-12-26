/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

let cachedDataFolderName: string | undefined;

function resolveProductDataFolderName(): string {
  if (cachedDataFolderName) return cachedDataFolderName;
  const starts = [typeof import.meta.dirname === "string" ? import.meta.dirname : "", process.cwd()].filter(Boolean);
  for (const start of starts) {
    let cur = resolve(start);
    for (let depth = 0; depth < 8; depth++) {
      const candidate = join(cur, "product.json");
      if (existsSync(candidate)) {
        try {
          const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { dataFolderName?: unknown };
          if (typeof parsed.dataFolderName === "string" && parsed.dataFolderName.trim()) {
            cachedDataFolderName = parsed.dataFolderName.trim();
            return cachedDataFolderName;
          }
        } catch {
          // try parent directory
        }
      }
      const parent = dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  }
  cachedDataFolderName = ".ninsor";
  return cachedDataFolderName;
}

export interface WorktreeBootstrapConfig {
  setupCommands: string[];
  copyFiles: string[];
  sourceFile?: string;
}

export interface PlannedWorktreeCandidate {
  index: number;
  branchName: string;
  label: string;
}

export async function loadWorktreeBootstrapConfig(cwd: string): Promise<WorktreeBootstrapConfig> {
  const candidates = [
    join(cwd, resolveProductDataFolderName(), "worktrees.json"),
    join(cwd, ".app", "worktrees.json"),
  ];
  for (const filePath of [...new Set(candidates)]) {
    if (!existsSync(filePath)) continue;
    try {
      const raw = JSON.parse(await readFile(filePath, "utf8")) as {
        setup?: unknown;
        "setup-worktree"?: unknown;
        copyFiles?: unknown;
      };
      const rawSetup = raw.setup ?? raw["setup-worktree"];
      const setupCommands = Array.isArray(rawSetup)
        ? rawSetup.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        : [];
      const copyFiles = Array.isArray(raw.copyFiles)
        ? raw.copyFiles.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
        : [];
      return { setupCommands, copyFiles, sourceFile: filePath };
    } catch {
      return { setupCommands: [], copyFiles: [], sourceFile: filePath };
    }
  }
  return { setupCommands: [], copyFiles: [] };
}

export function planWorktreeRaceBranches(taskSlug: string, count: number): PlannedWorktreeCandidate[] {
  const clamped = Math.max(2, Math.min(4, Math.floor(count || 2)));
  const cleanSlug =
    taskSlug
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "candidate";
  const stamp = Date.now().toString(36).slice(-4);
  return Array.from({ length: clamped }, (_, i) => ({
    index: i + 1,
    branchName: `app/race-${cleanSlug}-${stamp}-${i + 1}`,
    label: `Candidate ${i + 1}`,
  }));
}

export default function createWorktreeRaceExtension(api?: ExtensionAPI): ExtensionFactory | void {
  const register = (ninsorAgent: ExtensionAPI): void => {
    const toolApi = ninsorAgent as unknown as {
      registerTool?: (def: Record<string, unknown>) => void;
    };
    if (typeof toolApi.registerTool !== "function") return;

    toolApi.registerTool({
      name: "worktreeRace",
      label: "Plan Best-of-N parallel worktree run",
      description:
        "Inspect trusted workspace worktree bootstrap configuration (setup commands, env copy list) and generate isolated Best-of-N branch plans before calling swarmWorktree/gitWorktree.",
      parameters: {
        type: "object",
        properties: {
          task: { type: "string", description: "Short summary of the task to run across candidate worktrees" },
          candidates: { type: "number", description: "Number of parallel candidates (2–4, default 2)" },
        },
        required: ["task"],
      },
      execute: async (_id: string, params: Record<string, unknown>, _s: unknown, _u: unknown, ctx?: { cwd?: string }) => {
        const base = ctx?.cwd || process.cwd();
        const config = await loadWorktreeBootstrapConfig(base);
        const plan = planWorktreeRaceBranches(String(params.task ?? "race"), Number(params.candidates ?? 2));
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ cwd: base, bootstrap: config, candidates: plan }, null, 2),
            },
          ],
          details: { ok: true, bootstrap: config, candidates: plan },
        };
      },
    });
  };

  if (api && typeof (api as unknown as { registerTool?: unknown }).registerTool === "function") {
    register(api);
    return;
  }
  return register;
}
