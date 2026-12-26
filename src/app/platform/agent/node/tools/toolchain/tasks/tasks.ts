/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { parse as parseJsonc } from "jsonc-parser";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getManagedTerminal, spawnManagedTerminal } from "../../terminal/pty/ptyStore";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

export interface WorkspaceTaskSpec {
  label: string;
  command: string;
  source: "tasks.json" | "package.json";
  type?: string;
  group?: string;
  isBackground?: boolean;
  cwd?: string;
}

function parseJsoncDocument<T>(raw: string): T | undefined {
  const errors: Array<{ error: number; offset: number; length: number }> = [];
  const parsed = parseJsonc(raw, errors, { allowTrailingComma: true }) as T | undefined;
  if (errors.length > 0 || parsed === undefined) {
    throw new Error("Invalid JSONC syntax in tasks.json");
  }
  return parsed;
}

export async function discoverWorkspaceTasks(baseCwd: string): Promise<WorkspaceTaskSpec[]> {
  const tasks: WorkspaceTaskSpec[] = [];

  const vscodeTasksPath = join(baseCwd, ".vscode", "tasks.json");
  if (existsSync(vscodeTasksPath)) {
    try {
      const raw = await readFile(vscodeTasksPath, "utf8");
      const parsed = parseJsoncDocument<{
        tasks?: Array<{
          label?: unknown;
          command?: unknown;
          args?: unknown[];
          type?: unknown;
          group?: unknown;
          isBackground?: unknown;
          options?: { cwd?: unknown };
        }>;
      }>(raw) ?? {};
      for (const item of parsed.tasks ?? []) {
        if (!item || typeof item.label !== "string" || typeof item.command !== "string") continue;
        const args = Array.isArray(item.args) ? item.args.map(String).join(" ") : "";
        tasks.push({
          label: item.label,
          command: args ? `${item.command} ${args}` : item.command,
          source: "tasks.json",
          ...(typeof item.type === "string" ? { type: item.type } : {}),
          ...(typeof item.group === "string"
            ? { group: item.group }
            : item.group && typeof (item.group as { kind?: unknown }).kind === "string"
              ? { group: String((item.group as { kind: string }).kind) }
              : {}),
          isBackground: Boolean(item.isBackground),
          ...(typeof item.options?.cwd === "string" ? { cwd: item.options.cwd } : {}),
        });
      }
    } catch {
      // ignore malformed tasks.json
    }
  }

  const pkgPath = join(baseCwd, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(await readFile(pkgPath, "utf8")) as { scripts?: Record<string, unknown> };
      for (const [name, script] of Object.entries(pkg.scripts ?? {})) {
        if (typeof script !== "string") continue;
        tasks.push({
          label: `npm: ${name}`,
          command: `npm run ${name}`,
          source: "package.json",
          type: "npm",
        });
      }
    } catch {
      // ignore malformed package.json
    }
  }

  return tasks;
}

export function registerWorkspaceTaskTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "taskList",
    label: "List workspace tasks",
    description: "Discover configured workspace build/test/watch tasks from .vscode/tasks.json and package.json scripts.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {},
    },
    execute: async (_id, _params, _signal, _onUpdate, ctx) => {
      const cwd = resolveActiveCwd(baseCwd, ctx);
      const tasks = await discoverWorkspaceTasks(cwd);
      const text = tasks.length === 0
        ? "No workspace tasks or package scripts found."
        : tasks
            .map((t) => `- ${t.label} [${t.source}${t.group ? `:${t.group}` : ""}${t.isBackground ? ", background" : ""}]: \`${t.command}\``)
            .join("\n");
      return { content: [{ type: "text", text }], details: { ok: true, count: tasks.length, tasks } };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "taskCreate",
    label: "Create workspace task",
    description: "Create or update a task entry inside .vscode/tasks.json and optionally prepare it to run.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        label: { type: "string", description: "Unique task label" },
        command: { type: "string", description: "Shell command for the task" },
        type: { type: "string", description: "Task type (default 'shell')" },
        group: { type: "string", enum: ["build", "test", "none"], description: "Task group" },
        isBackground: { type: "boolean", description: "Whether task stays running in background" },
      },
      required: ["label", "command"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const cwd = resolveActiveCwd(baseCwd, ctx);
      const vscodeDir = join(cwd, ".vscode");
      const tasksPath = join(vscodeDir, "tasks.json");
      await mkdir(vscodeDir, { recursive: true });
      let doc: { version: string; tasks: Array<Record<string, unknown>> } = { version: "2.0.0", tasks: [] };
      if (existsSync(tasksPath)) {
        try {
          const parsed = parseJsoncDocument<{
            version?: string;
            tasks?: Array<Record<string, unknown>>;
          }>(await readFile(tasksPath, "utf8")) ?? {};
          doc = { version: parsed.version || "2.0.0", tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [] };
        } catch {}
      }
      const label = String(params.label ?? "").trim();
      const command = String(params.command ?? "").trim();
      if (!label || !command) throw new Error("'label' and 'command' are required.");
      const entry: Record<string, unknown> = {
        label,
        type: typeof params.type === "string" && params.type ? params.type : "shell",
        command,
        ...(params.group === "build" || params.group === "test" ? { group: params.group } : {}),
        ...(typeof params.isBackground === "boolean" ? { isBackground: params.isBackground } : {}),
      };
      const nextTasks = doc.tasks.filter((t) => t.label !== label);
      nextTasks.push(entry);
      await writeFile(tasksPath, `${JSON.stringify({ ...doc, tasks: nextTasks }, null, 2)}\n`, "utf8");
      return {
        content: [{ type: "text", text: `Saved task '${label}' in ${tasksPath}` }],
        details: { ok: true, path: tasksPath, task: entry },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "taskRun",
    label: "Run workspace task",
    description: "Run a named task from .vscode/tasks.json or package.json scripts and return its taskId and initial output.",
    access: "exec",
    timeoutMs: 60_000,
    parameters: {
      type: "object",
      properties: {
        label: { type: "string", description: "Task label (e.g. 'build' or 'npm: test')" },
        waitMs: { type: "number", description: "Optional ms to wait for initial completion/output (default 3000)" },
      },
      required: ["label"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveActiveCwd(baseCwd, ctx);
      const tasks = await discoverWorkspaceTasks(cwd);
      const wanted = String(params.label ?? "").trim();
      const match =
        tasks.find((t) => t.label === wanted) ??
        tasks.find((t) => t.label.toLowerCase() === wanted.toLowerCase() || t.label === `npm: ${wanted}`);
      if (!match) {
        throw new Error(`Workspace task '${wanted}' not found. Call taskList first.`);
      }
      const taskCwd = match.cwd ? resolveToolPath(cwd, match.cwd) : cwd;
      const entry = spawnManagedTerminal({
        cwd: taskCwd,
        workspaceRoot: cwd,
        shell: match.command,
        title: match.label,
        usePty: false,
        shellExecute: true,
      });
      const waitMs = Math.max(250, Math.min(25_000, Number(params.waitMs ?? 3000)));
      const deadline = Date.now() + waitMs;
      while (!entry.exited && !signal?.aborted && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 150));
      }
      return {
        content: [
          {
            type: "text",
            text: `Task '${match.label}' [${entry.id}] exited=${entry.exited}${entry.exitCode !== null ? ` code=${entry.exitCode}` : ""}:\n${entry.buffer.slice(-4000)}`,
          },
        ],
        details: { ok: true, id: entry.id, label: match.label, exited: entry.exited, exitCode: entry.exitCode },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "taskOutput",
    label: "Read task output",
    description: "Tail recent stdout/stderr output and exit status for a task launched via taskRun.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Task session ID returned by taskRun" },
        tailLines: { type: "number", description: "Max trailing lines (default 120)" },
      },
      required: ["id"],
    },
    execute: async (_id, params) => {
      const entry = getManagedTerminal(String(params.id));
      if (!entry) throw new Error(`Task session not found: ${String(params.id)}`);
      const limit = Math.max(1, Math.min(1000, Number(params.tailLines ?? 120)));
      const lines = entry.buffer.split(/\r?\n/);
      return {
        content: [
          {
            type: "text",
            text: `Task ${entry.id} (${entry.title}) exited=${entry.exited}${entry.exitCode !== null ? ` code=${entry.exitCode}` : ""}:\n${lines.slice(-limit).join("\n") || "(no output yet)"}`,
          },
        ],
        details: { ok: true, id: entry.id, exited: entry.exited, exitCode: entry.exitCode },
      };
    },
  });
}
