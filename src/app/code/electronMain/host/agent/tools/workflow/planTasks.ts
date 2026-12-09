/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { withFileWriteLock } from "../fs/fileWriteQueue";
import { registerGuardedTool } from "../toolSafety";

interface TaskItem {
  id: string;
  title: string;
  status: "todo" | "inProgress" | "done" | "blocked";
  notes?: string;
}

function workflowDir(baseCwd: string): string {
  return join(baseCwd, ".app", "workflow");
}

function safeName(raw: string, fallback: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9.]/g, "").slice(0, 64);
  return clean || fallback;
}

export function registerPlanAndArtifactTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "planSet",
    label: "Create or update plan",
    description: "Write or update a persistent Markdown implementation plan for the active workspace.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Plan title" },
        markdown: { type: "string", description: "Full Markdown plan content" },
        approved: { type: "boolean", description: "Whether plan is approved (default false)" },
      },
      required: ["markdown"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd);
      await mkdir(dir, { recursive: true });
      const planFile = join(dir, "plan.md");
      const metaFile = join(dir, "planMeta.json");
      const markdown = String(params.markdown);
      await writeFile(planFile, markdown, "utf8");
      const meta = {
        title: typeof params.title === "string" && params.title.trim() ? params.title.trim() : "Implementation Plan",
        approved: Boolean(params.approved),
        updatedAt: new Date().toISOString(),
        chars: markdown.length,
      };
      await writeFile(metaFile, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
      return {
        content: [{ type: "text", text: `Saved plan to ${planFile} (${markdown.length} chars, approved=${meta.approved})` }],
        details: { ok: true, planFile, markdown, ...meta },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "planGet",
    label: "Read current plan",
    description: "Read the stored workspace implementation plan and approval status.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async (_id, _params, _signal, _onUpdate, ctx) => {
      const dir = workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd);
      const planFile = join(dir, "plan.md");
      const metaFile = join(dir, "planMeta.json");
      if (!existsSync(planFile)) {
        return { content: [{ type: "text", text: "No active plan stored in workspace." }], details: { ok: true, exists: false } };
      }
      const [markdown, metaRaw] = await Promise.all([
        readFile(planFile, "utf8"),
        existsSync(metaFile) ? readFile(metaFile, "utf8") : Promise.resolve("{}"),
      ]);
      const meta = JSON.parse(metaRaw) as Record<string, unknown>;
      return {
        content: [{ type: "text", text: `${JSON.stringify(meta)}\n\n${markdown}` }],
        details: { ok: true, exists: true, ...meta },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "taskSet",
    label: "Manage task checklist",
    description: "Add, update, list, or clear structured agent task checklist items in the workspace.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "upsert", "remove", "clear"], description: "Task list action" },
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              status: { type: "string", enum: ["todo", "inProgress", "done", "blocked"] },
              notes: { type: "string" },
            },
          },
          description: "Task items to upsert cleanly",
        },
        removeId: { type: "string", description: "Task ID to remove when action='remove'" },
      },
      required: ["action"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd);
      const file = join(dir, "tasks.json");
      return withFileWriteLock(file, async () => {
        await mkdir(dir, { recursive: true });
        let items: TaskItem[] = existsSync(file) ? (JSON.parse(await readFile(file, "utf8")) as TaskItem[]) : [];
        const action = String(params.action);

        if (action === "clear") {
          items = [];
        } else if (action === "remove") {
          const rid = String(params.removeId ?? "");
          items = items.filter((t) => t.id !== rid);
        } else if (action === "upsert" && Array.isArray(params.tasks)) {
          for (const raw of params.tasks as Array<Record<string, unknown>>) {
            const id = String(raw.id ?? "").trim();
            if (!id) continue;
            const idx = items.findIndex((t) => t.id === id);
            const next: TaskItem = {
              id,
              title: String(raw.title ?? items[idx]?.title ?? id),
              status: (raw.status as TaskItem["status"]) ?? items[idx]?.status ?? "todo",
              ...(raw.notes !== undefined ? { notes: String(raw.notes) } : items[idx]?.notes ? { notes: items[idx]!.notes } : {}),
            };
            if (idx >= 0) items[idx] = next;
            else items.push(next);
          }
        }

        if (action !== "list") {
          await writeFile(file, `${JSON.stringify(items, null, 2)}\n`, "utf8");
        }
        return {
          content: [{ type: "text", text: JSON.stringify({ count: items.length, tasks: items }, null, 2) }],
          details: { ok: true, count: items.length, tasks: items },
        };
      });
    },
  });

  registerGuardedTool(pi, {
    name: "artWrite",
    label: "Write workflow artifact",
    description: "Create or overwrite a persistent Markdown/JSON/text artifact in .app/artifacts/.",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Artifact filename e.g. 'report.md'" },
        content: { type: "string", description: "Artifact text content" },
      },
      required: ["name", "content"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = join(workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd), "artifacts");
      await mkdir(dir, { recursive: true });
      const fileName = safeName(basename(String(params.name)), "artifact.md");
      const outPath = join(dir, fileName);
      const body = String(params.content ?? "");
      await writeFile(outPath, body, "utf8");
      return {
        content: [{ type: "text", text: `Saved artifact ${fileName} (${body.length} chars) at ${outPath}` }],
        details: { ok: true, name: fileName, path: outPath, bytes: Buffer.byteLength(body, "utf8") },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "artRead",
    label: "List or read artifacts",
    description: "List all saved workspace artifacts or read a specific artifact's contents.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Optional artifact filename to read; omit to list all" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = join(workflowDir((ctx as { cwd?: string } | undefined)?.cwd || baseCwd), "artifacts");
      if (!existsSync(dir)) {
        return { content: [{ type: "text", text: "No artifacts saved yet." }], details: { ok: true, count: 0 } };
      }
      if (typeof params.name === "string" && params.name.trim()) {
        const fileName = safeName(basename(params.name.trim()), "");
        if (!fileName) {
          throw new Error("Invalid artifact filename.");
        }
        const target = join(dir, fileName);
        const text = await readFile(target, "utf8");
        return { content: [{ type: "text", text }], details: { ok: true, name: fileName, path: target } };
      }
      const names = await readdir(dir);
      const items = await Promise.all(
        names.map(async (n) => {
          const st = await stat(join(dir, n));
          return { name: n, bytes: st.size, modifiedAt: st.mtime.toISOString() };
        }),
      );
      return {
        content: [{ type: "text", text: JSON.stringify(items, null, 2) }],
        details: { ok: true, count: items.length, artifacts: items },
      };
    },
  });
}
