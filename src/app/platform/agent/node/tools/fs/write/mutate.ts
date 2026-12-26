/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, rename, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { isAgentWorkerProcess } from "../../../../../../code/electronMain/agentSlot/workerBridge";
import { registerGuardedTool } from "../../common/toolSafety";
import { resolveActiveCwd, resolveToolPath } from "../workspace/paths";

async function trashOrQuarantine(absPath: string, baseCwd: string): Promise<{ method: "trash" | "quarantine"; destination?: string }> {
  if (!isAgentWorkerProcess()) {
    try {
      const electronPkg = "electron";
      const electronMod = (await import(/* @vite-ignore */ electronPkg)) as { shell?: { trashItem?: (p: string) => Promise<void> } };
      if (electronMod.shell?.trashItem) {
        await electronMod.shell.trashItem(absPath);
        return { method: "trash" };
      }
    } catch {
      // Fall back to reversible workspace quarantine when invoked outside Electron main
    }
  }
  const trashDir = join(baseCwd, ".appTrash");
  await mkdir(trashDir, { recursive: true });
  const destination = join(trashDir, `${Date.now()}-${basename(absPath)}`);
  await rename(absPath, destination);
  return { method: "quarantine", destination };
}

export function registerFsMutationTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "fsCopy",
    label: "Copy path",
    description: "Copy a file or directory recursively with overwrite protection.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", description: "Source path" },
        destination: { type: "string", description: "Destination path" },
        overwrite: { type: "boolean", description: "Overwrite if destination exists (default false)" },
      },
      required: ["source", "destination"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const src = resolveToolPath(activeCwd, params.source);
      const dst = resolveToolPath(activeCwd, params.destination);
      const overwrite = Boolean(params.overwrite);
      if (!existsSync(src)) throw new Error(`Source not found: ${src}`);
      if (!overwrite && existsSync(dst)) throw new Error(`Destination already exists: ${dst}`);
      await mkdir(dirname(dst), { recursive: true });
      await cp(src, dst, { recursive: true, force: overwrite, errorOnExist: !overwrite });
      return {
        content: [{ type: "text", text: `Copied ${src} -> ${dst}` }],
        details: { ok: true, source: src, destination: dst },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "fsMove",
    label: "Move or rename",
    description: "Move or rename a file or folder safely, creating parent folders if needed.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        source: { type: "string", description: "Current path" },
        destination: { type: "string", description: "New path" },
        overwrite: { type: "boolean", description: "Replace existing destination (default false)" },
      },
      required: ["source", "destination"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const src = resolveToolPath(activeCwd, params.source);
      const dst = resolveToolPath(activeCwd, params.destination);
      const overwrite = Boolean(params.overwrite);
      if (!existsSync(src)) throw new Error(`Source not found: ${src}`);
      if (!overwrite && existsSync(dst)) throw new Error(`Destination already exists: ${dst}`);
      await mkdir(dirname(dst), { recursive: true });
      await rename(src, dst);
      return {
        content: [{ type: "text", text: `Moved ${src} -> ${dst}` }],
        details: { ok: true, source: src, destination: dst },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "fsTrash",
    label: "Move to Trash",
    description: "Safely delete a file or folder by moving it to the OS Recycle Bin / Trash.",
    access: "destructive",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to move to Trash" },
      },
      required: ["path"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const target = resolveToolPath(activeCwd, params.path);
      await stat(target);
      const res = await trashOrQuarantine(target, activeCwd);
      return {
        content: [{ type: "text", text: `Moved ${target} to ${res.method}${res.destination ? ` (${res.destination})` : ""}` }],
        details: { ok: true, path: target, ...res },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "fsRenameBatch",
    label: "Batch rename",
    description: "Batch-rename matching filenames in a directory using regex search/replace with dryRun preview.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "Target directory (defaults to workspace root)" },
        pattern: { type: "string", description: "RegExp source matched against filenames" },
        replacement: { type: "string", description: "Replacement string (supports $1 capture groups)" },
        dryRun: { type: "boolean", description: "Preview planned renames without changing disk (default true)" },
      },
      required: ["pattern", "replacement"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.directory);
      const re = new RegExp(String(params.pattern));
      const replacement = String(params.replacement);
      const dryRun = params.dryRun === undefined ? true : Boolean(params.dryRun);
      const entries = await readdir(dir, { withFileTypes: true });
      const planned: Array<{ from: string; to: string }> = [];
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (!re.test(entry.name)) continue;
        const nextName = entry.name.replace(re, replacement);
        if (nextName && nextName !== entry.name) {
          planned.push({ from: join(dir, entry.name), to: join(dir, nextName) });
        }
      }
      if (!dryRun) {
        const seenTargets = new Set<string>();
        for (const item of planned) {
          if (seenTargets.has(item.to) || existsSync(item.to)) {
            throw new Error(`Batch rename collision at destination: ${item.to}`);
          }
          seenTargets.add(item.to);
        }
        for (const item of planned) {
          await rename(item.from, item.to);
        }
      }
      return {
        content: [
          {
            type: "text",
            text: planned.length === 0
              ? "No files matched the pattern."
              : `${dryRun ? "[Dry run] Planned" : "Applied"} ${planned.length} rename(s):\n${planned.map((p) => `- ${basename(p.from)} -> ${basename(p.to)}`).join("\n")}`,
          },
        ],
        details: { ok: true, dryRun, count: planned.length, renames: planned },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "dirCreate",
    label: "Create directory",
    description: "Create a directory recursively (mkdir -p), succeeding idempotently if it already exists.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        dirPath: { type: "string", description: "Directory path to create" },
      },
      required: ["dirPath"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const target = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.dirPath);
      await mkdir(target, { recursive: true });
      return {
        content: [{ type: "text", text: `Directory ready: ${target}` }],
        details: { ok: true, path: target },
      };
    },
  });
}
