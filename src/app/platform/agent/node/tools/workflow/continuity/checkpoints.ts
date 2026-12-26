/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { brainDir } from "@app/storage";
import { createPatch } from "diff";
import {
  MAX_PINNED_CHARS,
  MAX_PINNED_ITEMS,
  readCanonicalWorkspacePins,
  writeCanonicalWorkspacePins,
  type CanonicalPinRecord,
} from "../../../brain/memory/contextPin";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

interface CheckpointRecord {
  path: string;
  existed: boolean;
  content?: string;
}

interface SavedCheckpoint {
  id: string;
  label: string;
  createdAt: string;
  records: CheckpointRecord[];
}

function ckptDir(baseCwd: string): string {
  return join(baseCwd, ".app", "checkpoints");
}

function flowDir(baseCwd: string): string {
  return join(baseCwd, ".app", "workflow");
}

function resolveSessionThreadId(ctx: unknown): string | undefined {
  const rec = ctx as { sessionManager?: { getSessionId?: () => string }; sessionId?: string } | undefined;
  const id = rec?.sessionManager?.getSessionId?.() ?? rec?.sessionId;
  return typeof id === "string" && id.trim() ? id.trim() : undefined;
}

export function registerCheckpointAndSessionTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "ckptSave",
    label: "Save workspace checkpoint",
    description: "Capture a reversible snapshot of specified workspace files before making risky edits.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        label: { type: "string", description: "Human label for checkpoint" },
        paths: { type: "array", items: { type: "string" }, description: "File paths to snapshot" },
      },
      required: ["label", "paths"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const dir = ckptDir(activeCwd);
      await mkdir(dir, { recursive: true });
      const paths = Array.isArray(params.paths) ? params.paths.map(String).filter(Boolean) : [];
      if (paths.length === 0) throw new Error("'paths' must include at least one file path.");
      const records: CheckpointRecord[] = await Promise.all(
        paths.map(async (p) => {
          const abs = resolveToolPath(activeCwd, p);
          const rel = relative(activeCwd, abs);
          if (!existsSync(abs)) return { path: rel, existed: false };
          return { path: rel, existed: true, content: await readFile(abs, "utf8") };
        }),
      );
      const id = `ckpt-${Date.now().toString(36)}`;
      const payload: SavedCheckpoint = {
        id,
        label: String(params.label),
        createdAt: new Date().toISOString(),
        records,
      };
      await writeFile(join(dir, `${id}.json`), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
      return {
        content: [{ type: "text", text: `Saved checkpoint ${id} ('${payload.label}', ${records.length} file(s))` }],
        details: { ok: true, id, label: payload.label, fileCount: records.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "ckptDiff",
    label: "Diff checkpoint vs workspace",
    description: "List checkpoints or show unified diffs between a checkpoint and the current workspace.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Optional checkpoint ID; omit to list all checkpoints" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const dir = ckptDir(activeCwd);
      if (!existsSync(dir)) {
        return { content: [{ type: "text", text: "No checkpoints saved." }], details: { ok: true, count: 0 } };
      }
      if (!params.id) {
        const files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
        const summaries = await Promise.all(
          files.map(async (f) => {
            const parsed = JSON.parse(await readFile(join(dir, f), "utf8")) as SavedCheckpoint;
            return { id: parsed.id, label: parsed.label, createdAt: parsed.createdAt, files: parsed.records.length };
          }),
        );
        return {
          content: [{ type: "text", text: JSON.stringify(summaries, null, 2) }],
          details: { ok: true, count: summaries.length, checkpoints: summaries },
        };
      }
      const ckptFile = join(dir, `${String(params.id).replace(/[^a-zA-Z0-9-]/g, "")}.json`);
      const ckpt = JSON.parse(await readFile(ckptFile, "utf8")) as SavedCheckpoint;
      const patches: string[] = [];
      for (const rec of ckpt.records) {
        const abs = resolveToolPath(activeCwd, rec.path);
        const current = existsSync(abs) ? await readFile(abs, "utf8") : "";
        const baseline = rec.existed ? rec.content ?? "" : "";
        if (current !== baseline) {
          patches.push(createPatch(rec.path, baseline, current, ckpt.id, "workspace"));
        }
      }
      return {
        content: [{ type: "text", text: patches.length ? patches.join("\n") : `Workspace matches checkpoint ${ckpt.id}.` }],
        details: { ok: true, id: ckpt.id, changedFiles: patches.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "ckptLoad",
    label: "Restore checkpoint",
    description: "Roll back workspace files to a previously saved checkpoint snapshot.",
    access: "destructive",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Checkpoint ID to restore" },
      },
      required: ["id"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const ckptFile = join(ckptDir(activeCwd), `${String(params.id).replace(/[^a-zA-Z0-9-]/g, "")}.json`);
      const ckpt = JSON.parse(await readFile(ckptFile, "utf8")) as SavedCheckpoint;
      for (const rec of ckpt.records) {
        const abs = resolveToolPath(activeCwd, rec.path);
        if (!rec.existed) {
          if (existsSync(abs)) await rm(abs, { force: true });
        } else {
          await mkdir(dirname(abs), { recursive: true });
          await writeFile(abs, rec.content ?? "", "utf8");
        }
      }
      return {
        content: [{ type: "text", text: `Restored ${ckpt.records.length} file(s) from checkpoint ${ckpt.id}` }],
        details: { ok: true, id: ckpt.id, fileCount: ckpt.records.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "sessExport",
    label: "Export workflow report",
    description: "Export current plan, tasks, pinned context, and notes into a standalone Markdown report.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        outputPath: { type: "string", description: "Destination Markdown path (default '.app/workflow/report.md')" },
        summary: { type: "string", description: "Optional session summary text" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const sessionBrain = brainDir(resolveSessionThreadId(ctx));
      const wDir = flowDir(activeCwd);
      await mkdir(sessionBrain, { recursive: true });
      const outPath = resolveToolPath(activeCwd, params.outputPath ?? ".app/workflow/report.md");
      const planPath = existsSync(join(sessionBrain, "implementation_plan.md"))
        ? join(sessionBrain, "implementation_plan.md")
        : join(wDir, "plan.md");
      const taskPath = existsSync(join(sessionBrain, "task.md"))
        ? join(sessionBrain, "task.md")
        : join(wDir, "tasks.json");
      const plan = existsSync(planPath) ? await readFile(planPath, "utf8") : "(none)";
      const tasks = existsSync(taskPath) ? await readFile(taskPath, "utf8") : "[]";
      const pinsList = readCanonicalWorkspacePins(activeCwd);
      const pins =
        pinsList.length > 0
          ? JSON.stringify(pinsList, null, 2)
          : existsSync(join(wDir, "pins.json"))
            ? await readFile(join(wDir, "pins.json"), "utf8")
            : "[]";
      const md = [
        `# App Session Report`,
        `Generated: ${new Date().toISOString()}`,
        params.summary ? `\n## Summary\n${String(params.summary)}` : "",
        `\n## Plan\n${plan}`,
        `\n## Tasks\n${taskPath.endsWith(".md") ? tasks : `\`\`\`json\n${tasks}\n\`\`\``}`,
        `\n## Pinned Context\n\`\`\`json\n${pins}\n\`\`\``,
      ].filter(Boolean).join("\n");
      await mkdir(dirname(outPath), { recursive: true });
      await writeFile(outPath, `${md}\n`, "utf8");
      return {
        content: [{ type: "text", text: `Exported session report to ${outPath}` }],
        details: { ok: true, outputPath: outPath },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "sessFork",
    label: "Snapshot session branch",
    description: "Create a named snapshot branch of current plan, tasks, and pinned context for safe experimentation.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        branchName: { type: "string", description: "Fork branch name" },
      },
      required: ["branchName"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const name = String(params.branchName).replace(/[^a-zA-Z0-9]/g, "") || "fork";
      const sessionBrain = brainDir(resolveSessionThreadId(ctx));
      const wDir = flowDir(resolveActiveCwd(baseCwd, ctx));
      const forkDir = join(sessionBrain, "forks", name);
      await mkdir(forkDir, { recursive: true });
      const copied: string[] = [];
      for (const f of ["implementation_plan.md", "planMeta.json", "task.md", "walkthrough.md"]) {
        const src = join(sessionBrain, f);
        if (existsSync(src)) {
          await writeFile(join(forkDir, f), await readFile(src, "utf8"), "utf8");
          copied.push(f);
        }
      }
      for (const f of ["plan.md", "planMeta.json", "tasks.json", "pins.json"]) {
        if (copied.includes(f)) continue;
        const src = join(wDir, f);
        if (existsSync(src)) {
          await writeFile(join(forkDir, f), await readFile(src, "utf8"), "utf8");
          copied.push(f);
        }
      }
      return {
        content: [{ type: "text", text: `Created workflow fork '${name}' (${copied.length} state file(s)) at ${forkDir}` }],
        details: { ok: true, branchName: name, forkDir, copied },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "ctxPin",
    label: "Pin workspace context",
    description: "Pin or unpin high-priority files, symbols, or architectural invariants in session context.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "pin", "unpin"], description: "Pin action" },
        key: { type: "string", description: "Pin identifier (e.g. file path or symbol)" },
        note: { type: "string", description: "Reason or constraint attached to pin" },
      },
      required: ["action"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      let pins: CanonicalPinRecord[] = readCanonicalWorkspacePins(activeCwd).map((entry) => ({
        key: entry.key,
        ...(entry.content ? { note: entry.content } : {}),
        pinnedAt: entry.pinnedAt > 0 ? new Date(entry.pinnedAt).toISOString() : new Date().toISOString(),
      }));
      const action = String(params.action);
      if (action === "pin") {
        const key = String(params.key ?? "").trim().slice(0, 256);
        if (!key) throw new Error("'key' is required to pin context.");
        const note = params.note ? String(params.note).trim().slice(0, MAX_PINNED_CHARS) : undefined;
        pins = pins.filter((p) => p.key !== key);
        if (pins.length >= MAX_PINNED_ITEMS) {
          throw new Error(`Pin capacity reached (max ${MAX_PINNED_ITEMS}). Unpin an entry first.`);
        }
        pins.push({ key, ...(note ? { note } : {}), pinnedAt: new Date().toISOString() });
      } else if (action === "unpin") {
        const key = String(params.key ?? "").trim();
        pins = pins.filter((p) => p.key !== key);
      }
      if (action !== "list") {
        writeCanonicalWorkspacePins(activeCwd, pins);
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ count: pins.length, pins }, null, 2) }],
        details: { ok: true, count: pins.length, pins },
      };
    },
  });
}
