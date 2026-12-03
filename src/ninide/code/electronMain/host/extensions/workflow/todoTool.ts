/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withFileWriteLock } from "../fs/fileWriteQueue";
import { registerGuardedTool } from "../toolSafety";

export interface TodoItem {
  id: string;
  title: string;
  status: "todo" | "inProgress" | "done" | "blocked";
}

export function registerTodoListTool(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "todoList",
    label: "Manage agent todo list",
    description:
      "Read or replace the active multi-step agent todo checklist (Copilot manage_todo_list workflow).",
    access: "write",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "array",
          description: "Complete ordered todo list (omit when merely reading current items)",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              status: { type: "string", enum: ["todo", "inProgress", "done", "blocked"] },
            },
            required: ["id", "title", "status"],
          },
        },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = (ctx as { cwd?: string } | undefined)?.cwd || baseCwd;
      const dir = join(activeCwd, ".ninide", "workflow");
      const file = join(dir, "tasks.json");
      return withFileWriteLock(file, async () => {
        if (!Array.isArray(params.items)) {
          const existing: TodoItem[] = existsSync(file) ? (JSON.parse(await readFile(file, "utf8")) as TodoItem[]) : [];
          return {
            content: [{ type: "text", text: JSON.stringify({ count: existing.length, tasks: existing }, null, 2) }],
            details: { ok: true, count: existing.length, tasks: existing },
          };
        }
        await mkdir(dir, { recursive: true });
        const next: TodoItem[] = (params.items as Array<Record<string, unknown>>).map((raw, idx) => ({
          id: String(raw.id ?? `step-${idx + 1}`),
          title: String(raw.title ?? ""),
          status: (raw.status as TodoItem["status"]) ?? "todo",
        }));
        await writeFile(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
        return {
          content: [{ type: "text", text: JSON.stringify({ count: next.length, tasks: next }, null, 2) }],
          details: { ok: true, count: next.length, tasks: next },
        };
      });
    },
  });
}
