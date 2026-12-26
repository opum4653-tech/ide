/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Clean-room TypeScript project onboarding and `.app/memories/` CRUD implementation
 *  built on Node.js filesystem APIs and App's `resolveToolPath` workspace confinement.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { applyHealedReplace } from "../../../../common/tools/fs/write/editHealing";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

const MEMORY_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function resolveMemoryFile(baseCwd: string, name: string): string {
  const clean = name.replace(/\.md$/i, "").trim();
  if (!MEMORY_NAME_RE.test(clean)) {
    throw new Error(`Invalid project memory name: ${name}`);
  }
  return resolveToolPath(baseCwd, `.app/memories/${clean}.md`);
}

export function registerProjectMemoryAndOnboardingTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "projectOnboard",
    label: "Onboard Project",
    description:
      "Scan workspace manifests, directory structure, and test/build scripts to generate '.app/memories/projectOverview.md'.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        force: { type: "boolean", description: "Regenerate even if projectOverview.md already exists" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const force = Boolean(params.force);
      const memDir = resolveToolPath(activeCwd, ".app/memories");
      const overviewPath = resolveMemoryFile(activeCwd, "projectOverview");
      if (!force && existsSync(overviewPath)) {
        const existing = await readFile(overviewPath, "utf8");
        return {
          content: [{ type: "text", text: existing }],
          details: { ok: true, cached: true, path: overviewPath },
        };
      }

      const topEntries = await readdir(activeCwd, { withFileTypes: true }).catch(() => []);
      const dirs = topEntries.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name);
      const manifests = ["package.json", "tsconfig.json", "pyproject.toml", "Cargo.toml", "go.mod"].filter((m) =>
        existsSync(join(activeCwd, m)),
      );

      let scriptsBlock = "";
      if (manifests.includes("package.json")) {
        try {
          const pkg = JSON.parse(await readFile(join(activeCwd, "package.json"), "utf8")) as {
            name?: string;
            scripts?: Record<string, string>;
          };
          const scriptLines = Object.entries(pkg.scripts ?? {})
            .slice(0, 15)
            .map(([k, v]) => `- \`${k}\`: \`${v}\``);
          if (scriptLines.length > 0) {
            scriptsBlock = `\n## Package Scripts (${pkg.name ?? "workspace"})\n${scriptLines.join("\n")}\n`;
          }
        } catch {
          // Ignore invalid package.json
        }
      }

      const summary = [
        "# Project Onboarding Overview",
        `- Workspace Root: \`${activeCwd}\``,
        `- Manifests Detected: ${manifests.length > 0 ? manifests.join(", ") : "none"}`,
        `- Top-Level Directories: ${dirs.slice(0, 25).join(", ") || "none"}`,
        scriptsBlock,
      ].join("\n");

      await mkdir(memDir, { recursive: true });
      await writeFile(overviewPath, summary, "utf8");
      return {
        content: [{ type: "text", text: summary }],
        details: { ok: true, cached: false, path: overviewPath },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "projectMemoryList",
    label: "List Project Memories",
    description: "List named markdown memory files stored in '.app/memories', optionally filtered by topic substring.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Optional substring filter" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const memDir = resolveToolPath(resolveActiveCwd(baseCwd, ctx), ".app/memories");
      if (!existsSync(memDir)) {
        return { content: [{ type: "text", text: JSON.stringify({ memories: [] }) }], details: { ok: true } };
      }
      const topic = typeof params.topic === "string" ? params.topic.trim().toLowerCase() : "";
      const entries = await readdir(memDir, { withFileTypes: true });
      const memories = entries
        .filter((e) => e.isFile() && e.name.endsWith(".md"))
        .map((e) => e.name.replace(/\.md$/i, ""))
        .filter((name) => !topic || name.toLowerCase().includes(topic));
      return {
        content: [{ type: "text", text: JSON.stringify({ memories }) }],
        details: { ok: true, count: memories.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "projectMemoryWrite",
    label: "Write Project Memory",
    description: "Create or overwrite a named markdown project memory file under '.app/memories/<name>.md'.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Memory file name (without .md)" },
        content: { type: "string", description: "Markdown content" },
      },
      required: ["name", "content"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const memDir = resolveToolPath(activeCwd, ".app/memories");
      const file = resolveMemoryFile(activeCwd, String(params.name ?? ""));
      await mkdir(memDir, { recursive: true });
      await writeFile(file, String(params.content ?? ""), "utf8");
      return { content: [{ type: "text", text: `Saved project memory '${params.name}'` }], details: { ok: true } };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "projectMemoryRead",
    label: "Read Project Memory",
    description: "Read a named markdown project memory file from '.app/memories/<name>.md'.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Memory name" },
      },
      required: ["name"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const file = resolveMemoryFile(resolveActiveCwd(baseCwd, ctx), String(params.name ?? ""));
      if (!existsSync(file)) throw new Error(`Project memory '${params.name}' not found`);
      const text = await readFile(file, "utf8");
      return { content: [{ type: "text", text }], details: { ok: true } };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "projectMemoryEdit",
    label: "Edit Project Memory",
    description: "Replace a matching substring in an existing project memory file.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
        oldText: { type: "string" },
        newText: { type: "string" },
      },
      required: ["name", "oldText", "newText"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const file = resolveMemoryFile(resolveActiveCwd(baseCwd, ctx), String(params.name ?? ""));
      if (!existsSync(file)) throw new Error(`Project memory '${params.name}' not found`);
      const cur = await readFile(file, "utf8");
      const oldText = String(params.oldText ?? "");
      if (!oldText.trim()) throw new Error("oldText cannot be empty");
      const healed = applyHealedReplace(cur, oldText, String(params.newText ?? ""), 1);
      if (!healed.matched || healed.updatedContent === undefined) {
        throw new Error(
          healed.ambiguous
            ? `oldText matched ${healed.occurrences} times in project memory; include more context.`
            : "oldText not found in project memory",
        );
      }
      await writeFile(file, healed.updatedContent, "utf8");
      return { content: [{ type: "text", text: `Updated project memory '${params.name}'` }], details: { ok: true } };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "projectMemoryDelete",
    label: "Delete Project Memory",
    description: "Delete a project memory file from '.app/memories'.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string" },
      },
      required: ["name"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const file = resolveMemoryFile(resolveActiveCwd(baseCwd, ctx), String(params.name ?? ""));
      if (existsSync(file)) await unlink(file);
      return { content: [{ type: "text", text: `Deleted project memory '${params.name}'` }], details: { ok: true } };
    },
  });
}
