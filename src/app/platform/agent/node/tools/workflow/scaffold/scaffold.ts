/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";

interface ScaffoldTemplateSpec {
  projectType: string;
  description: string;
  commands: string[];
  rules: string[];
}

const SCAFFOLD_TEMPLATES: readonly ScaffoldTemplateSpec[] = [
  {
    projectType: "vite",
    description: "Modern web app with Vite (React, Vue, Svelte, vanilla TypeScript).",
    commands: ["npm create vite@latest . -- --template react-ts"],
    rules: ["Verify tsconfig.json and package.json scripts after bootstrapping."],
  },
  {
    projectType: "next-js",
    description: "Full-stack React framework with App Router and TypeScript.",
    commands: ["npx create-next-app@latest . --ts --tailwind --eslint --app --use-npm"],
    rules: ["Do not overwrite existing config files unless workspace is empty."],
  },
  {
    projectType: "electron",
    description: "Cross-platform desktop application using Electron + Vite + React.",
    commands: ["npm create @quick-start/electron@latest . -- --template react-ts"],
    rules: ["Keep main, preload, and renderer boundaries strictly separated."],
  },
  {
    projectType: "mcp-server",
    description: "Model Context Protocol (MCP) server in TypeScript or Python.",
    commands: ["npm init -y && npm install @modelcontextprotocol/sdk zod"],
    rules: ["Expose well-typed JSON Schema tool definitions with stdio/HTTP transport."],
  },
  {
    projectType: "python-fastapi",
    description: "FastAPI web backend service in Python.",
    commands: ["python -m venv .venv && .venv/bin/pip install fastapi uvicorn[standard] pytest"],
    rules: ["Include typed Pydantic request/response schemas and pytest suite."],
  },
  {
    projectType: "vscode-extension",
    description: "VS Code extension project using TypeScript and Yeoman.",
    commands: ["npx --package yo --package generator-code -- yo code . --skipOpen -t ts"],
    rules: ["Inspect extension API signatures carefully via vscodeApiDocs when developing VS Code extensions."],
  },
];

function findVscodeDtsPath(startDir: string): string | null {
  let current = resolve(startDir);
  for (let i = 0; i < 6; i += 1) {
    const candidate = join(current, "node_modules", "@types", "vscode", "index.d.ts");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

export function registerWorkflowScaffoldTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "projectSetupInfo",
    label: "Project scaffold setup info",
    description: "Return vetted CLI scaffold commands, templates, and setup rules for creating new projects.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        projectType: { type: "string", description: "Optional filter e.g. 'vite', 'next-js', 'electron', 'mcp-server', 'python-fastapi', 'vscode-extension'" },
      },
    },
    execute: async (_id, params) => {
      const wanted = typeof params.projectType === "string" ? params.projectType.trim().toLowerCase() : "";
      const list = wanted
        ? SCAFFOLD_TEMPLATES.filter((t) => t.projectType.includes(wanted))
        : SCAFFOLD_TEMPLATES;
      const templates = list.length > 0 ? list : SCAFFOLD_TEMPLATES;
      return {
        content: [{ type: "text", text: JSON.stringify(templates, null, 2) }],
        details: { ok: true, count: templates.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "newWorkspace",
    label: "Validate or initialize new workspace",
    description: "Verify that a target workspace folder is empty (creating it if needed) and outline project generation steps.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        targetDir: { type: "string", description: "Target directory path (defaults to current workspace)" },
        query: { type: "string", description: "Description of the project to scaffold" },
      },
      required: ["query"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const targetDir = typeof params.targetDir === "string" && params.targetDir.trim()
        ? resolveToolPath(activeCwd, params.targetDir.trim())
        : resolve(activeCwd);
      await mkdir(targetDir, { recursive: true });
      const entries = (await readdir(targetDir)).filter((name) => !name.startsWith("."));
      if (entries.length > 0) {
        return {
          content: [
            {
              type: "text",
              text: `Directory ${targetDir} is not empty (${entries.length} existing entries). Specify a fresh subdirectory or confirm modifying the existing workspace.`,
            },
          ],
          details: { ok: false, empty: false, targetDir, existingCount: entries.length },
        };
      }
      return {
        content: [
          {
            type: "text",
            text: `Workspace directory ${targetDir} is empty and ready to scaffold: "${String(params.query)}". Call projectSetupInfo to pick a template command.`,
          },
        ],
        details: { ok: true, empty: true, targetDir },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "vscodeApiDocs",
    label: "Lookup VS Code extension API",
    description: "Search installed @types/vscode declarations lazily when developing a VS Code extension project.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "VS Code API namespace, interface, or method name (e.g. 'registerTool', 'window.createTerminal')" },
      },
      required: ["query"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const dtsPath = findVscodeDtsPath(activeCwd);
      if (!dtsPath) {
        return {
          content: [{ type: "text", text: "No local @types/vscode/index.d.ts found in this workspace; use web_fetch or dtsLookup instead." }],
          details: { ok: false, found: false },
        };
      }
      const query = String(params.query ?? "").trim().toLowerCase();
      const raw = await readFile(dtsPath, "utf8");
      const lines = raw.split(/\r?\n/);
      const matches: string[] = [];
      for (let i = 0; i < lines.length && matches.length < 15; i += 1) {
        if (lines[i]!.toLowerCase().includes(query)) {
          const start = Math.max(0, i - 1);
          const end = Math.min(lines.length, i + 4);
          matches.push(`// ${dtsPath}:${i + 1}\n${lines.slice(start, end).join("\n")}`);
          i += 3;
        }
      }
      return {
        content: [{ type: "text", text: matches.join("\n\n") || `No declarations matching '${query}' in ${dtsPath}.` }],
        details: { ok: true, found: matches.length > 0, count: matches.length },
      };
    },
  });
}
