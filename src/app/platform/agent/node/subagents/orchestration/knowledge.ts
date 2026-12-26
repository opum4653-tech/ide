/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { basename, join, relative } from "node:path";
import { product } from "@app/product";
import { getUnifiedSearchEngine } from "../../../../../code/electronMain/host/search/searchEngine";
import { resolveActiveCwd, resolveToolPath } from "../../tools/fs/workspace/paths";
import { registerGuardedTool } from "../../tools/common/toolSafety";

export function registerKnowledgeTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "codeRank",
    label: "Rank relevant codebase files",
    description: "Score and rank workspace files matching keywords using the multi-index Search Brain (Path + Trigram + Symbol + Dependency Graph).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search keywords or symbol terms" },
        limit: { type: "number", description: "Max ranked files (default 20)" },
      },
      required: ["query"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const query = String(params.query ?? "").trim();
      const limit = Math.max(1, Math.min(50, Number(params.limit ?? 20)));
      const res = await getUnifiedSearchEngine().searchBrain({
        cwd: activeCwd,
        query,
        maxResults: limit,
        verifyOnDisk: false,
        signal,
      });

      const byFile = new Map<string, { file: string; score: number; matchedTerms: string[] }>();
      for (const hit of res.hits) {
        const existing = byFile.get(hit.file);
        const tag = `${hit.method}:${hit.matchType}`;
        if (!existing) {
          byFile.set(hit.file, { file: hit.file, score: Number((hit.score * 100).toFixed(2)), matchedTerms: [tag] });
        } else {
          existing.score = Number(Math.max(existing.score, hit.score * 100).toFixed(2));
          if (!existing.matchedTerms.includes(tag)) existing.matchedTerms.push(tag);
        }
      }
      const top = [...byFile.values()].sort((a, b) => b.score - a.score).slice(0, limit);
      return {
        content: [{ type: "text", text: top.length ? JSON.stringify(top, null, 2) : "No matching files scored." }],
        details: { ok: true, count: top.length, files: top, coverage: res.coverage, intent: res.intent },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "dtsLookup",
    label: "Lookup package .d.ts types",
    description: "Inspect installed npm package TypeScript declaration (.d.ts) definitions inside node_modules.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        packageName: { type: "string", description: "Exact npm package name e.g. 'zod' or '@app/primitives'" },
        symbol: { type: "string", description: "Optional symbol or type name filter" },
      },
      required: ["packageName"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const pkgName = String(params.packageName ?? "").trim();
      const pkgDir = join(activeCwd, "node_modules", pkgName);
      if (!existsSync(pkgDir)) {
        throw new Error(`Package not found in node_modules: ${pkgName}`);
      }
      const dtsFiles: string[] = [];
      async function findDts(dir: string, depth: number): Promise<void> {
        if (depth > 4 || dtsFiles.length >= 20) return;
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const e of entries) {
          if (e.name === "node_modules") continue;
          const abs = join(dir, e.name);
          if (e.isDirectory()) await findDts(abs, depth + 1);
          else if (e.name.endsWith(".d.ts")) dtsFiles.push(abs);
        }
      }
      await findDts(pkgDir, 0);
      const symbol = typeof params.symbol === "string" && params.symbol.trim() ? params.symbol.trim() : "";
      const snippets: Array<{ file: string; lines: string[] }> = [];
      for (const file of dtsFiles) {
        const text = await readFile(file, "utf8").catch(() => "");
        const lines = text.split(/\r?\n/);
        const hits = symbol
          ? lines
              .map((l, i) => ({ l, i: i + 1 }))
              .filter((x) => x.l.includes(symbol))
              .slice(0, 15)
              .map((x) => `${x.i}: ${x.l.trim()}`)
          : lines.slice(0, 40);
        if (hits.length > 0) {
          snippets.push({ file: relative(activeCwd, file), lines: hits });
        }
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ packageName: pkgName, dtsCount: dtsFiles.length, snippets }, null, 2) }],
        details: { ok: true, dtsCount: dtsFiles.length, snippetCount: snippets.length },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "skillRead",
    label: "Discover or read skills",
    description: "List workspace/user SKILL.md skills or read a specific skill's full instructions.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Optional skill folder name to read; omit to list all skills" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const roots = [
        join(activeCwd, ".agents", "skills"),
        join(os.homedir(), ".gemini", "config", "skills"),
        join(os.homedir(), product.dataFolderName, "skills"),
      ];
      const skills: Array<{ name: string; path: string; scope: string }> = [];
      for (const root of roots) {
        if (!existsSync(root)) continue;
        const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
        for (const e of entries) {
          if (!e.isDirectory()) continue;
          const skillMd = join(root, e.name, "SKILL.md");
          if (existsSync(skillMd)) {
            skills.push({ name: e.name, path: skillMd, scope: root.startsWith(activeCwd) ? "workspace" : "user" });
          }
        }
      }
      if (typeof params.name === "string" && params.name.trim()) {
        const match = skills.find((s) => s.name === params.name);
        if (!match) throw new Error(`Skill not found: ${String(params.name)}`);
        const content = await readFile(match.path, "utf8");
        return { content: [{ type: "text", text: content }], details: { ok: true, ...match } };
      }
      return {
        content: [{ type: "text", text: skills.length ? JSON.stringify(skills, null, 2) : "No skills discovered." }],
        details: { ok: true, count: skills.length, skills },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "skillWrite",
    label: "Create or update skill",
    description: "Create or update a workspace skill SKILL.md under .agents/skills/<name>/SKILL.md.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "Skill directory name (alphanumeric/camelCase)" },
        description: { type: "string", description: "YAML frontmatter description" },
        instructions: { type: "string", description: "Markdown skill instructions body" },
      },
      required: ["name", "description", "instructions"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const cleanName = basename(String(params.name)).replace(/[^a-zA-Z0-9]/g, "") || "customSkill";
      const skillDir = resolveToolPath(resolveActiveCwd(baseCwd, ctx), join(".agents", "skills", cleanName));
      await mkdir(skillDir, { recursive: true });
      const file = join(skillDir, "SKILL.md");
      const content = [
        "---",
        `name: ${cleanName}`,
        `description: ${String(params.description).replace(/\r?\n/g, " ")}`,
        "---",
        "",
        String(params.instructions).trim(),
        "",
      ].join("\n");
      await writeFile(file, content, "utf8");
      return {
        content: [{ type: "text", text: `Saved skill '${cleanName}' to ${file}` }],
        details: { ok: true, name: cleanName, path: file },
      };
    },
  });
}
