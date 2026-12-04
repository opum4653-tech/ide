/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import { basename, join, relative } from "node:path";
import { buildWorkspaceRepoMap } from "../../../ipc/repomap";
import { loadWorkspaceIgnore, resolveToolPath } from "../../extensions/fs/paths";
import { registerGuardedTool } from "../../extensions/toolSafety";

export function registerKnowledgeTools(pi: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(pi, {
    name: "codeRank",
    label: "Rank relevant codebase files",
    description: "Score and rank workspace files matching keywords using RepoMap import centrality + lexical hits.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search keywords or symbol terms" },
        limit: { type: "number", description: "Max ranked files (default 20)" },
      },
      required: ["query"],
    },
    execute: async (_id, params) => {
      const terms = String(params.query ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      const limit = Math.max(1, Math.min(50, Number(params.limit ?? 20)));
      const ig = loadWorkspaceIgnore(baseCwd);
      const repoMap = await buildWorkspaceRepoMap(baseCwd, 80).catch(() => ({ files: [] as Array<{ file: string; rank: number }> }));
      const rankByFile = new Map(repoMap.files.map((f) => [f.file.replace(/\\/g, "/"), f.rank]));

      const scored: Array<{ file: string; score: number; matchedTerms: string[] }> = [];
      async function scan(dir: string, depth: number): Promise<void> {
        if (depth > 6 || scored.length > 600) return;
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const e of entries) {
          const abs = join(dir, e.name);
          const rel = relative(baseCwd, abs).replace(/\\/g, "/");
          if (rel && ig.ignores(e.isDirectory() ? `${rel}/` : rel)) continue;
          if (e.isDirectory()) {
            await scan(abs, depth + 1);
          } else if (/\.(ts|tsx|js|jsx|rs|py|md|json|css)$/i.test(e.name)) {
            const st = await stat(abs).catch(() => null);
            if (!st || st.size > 250_000) continue;
            const body = (await readFile(abs, "utf8").catch(() => "")).toLowerCase();
            const lowerRel = rel.toLowerCase();
            const matched: string[] = [];
            let score = (rankByFile.get(rel) ?? 0) * 10;
            for (const term of terms) {
              const pathHit = lowerRel.includes(term) ? 5 : 0;
              const bodyHit = body.includes(term) ? 2 : 0;
              if (pathHit + bodyHit > 0) {
                matched.push(term);
                score += pathHit + bodyHit;
              }
            }
            if (matched.length > 0) {
              scored.push({ file: rel, score: Number(score.toFixed(2)), matchedTerms: matched });
            }
          }
        }
      }

      await scan(baseCwd, 0);
      scored.sort((a, b) => b.score - a.score);
      const top = scored.slice(0, limit);
      return {
        content: [{ type: "text", text: top.length ? JSON.stringify(top, null, 2) : "No matching files scored." }],
        details: { ok: true, count: top.length, files: top },
      };
    },
  });

  registerGuardedTool(pi, {
    name: "dtsLookup",
    label: "Lookup package .d.ts types",
    description: "Inspect installed npm package TypeScript declaration (.d.ts) definitions inside node_modules.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        packageName: { type: "string", description: "Exact npm package name e.g. 'zod' or '@ninide/ui-primitives'" },
        symbol: { type: "string", description: "Optional symbol or type name filter" },
      },
      required: ["packageName"],
    },
    execute: async (_id, params) => {
      const pkgName = String(params.packageName ?? "").trim();
      const pkgDir = join(baseCwd, "node_modules", pkgName);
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
          snippets.push({ file: relative(baseCwd, file), lines: hits });
        }
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ packageName: pkgName, dtsCount: dtsFiles.length, snippets }, null, 2) }],
        details: { ok: true, dtsCount: dtsFiles.length, snippetCount: snippets.length },
      };
    },
  });

  registerGuardedTool(pi, {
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
    execute: async (_id, params) => {
      const roots = [
        join(baseCwd, ".agents", "skills"),
        join(os.homedir(), ".gemini", "config", "skills"),
        join(os.homedir(), ".ninide", "skills"),
      ];
      const skills: Array<{ name: string; path: string; scope: string }> = [];
      for (const root of roots) {
        if (!existsSync(root)) continue;
        const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
        for (const e of entries) {
          if (!e.isDirectory()) continue;
          const skillMd = join(root, e.name, "SKILL.md");
          if (existsSync(skillMd)) {
            skills.push({ name: e.name, path: skillMd, scope: root.startsWith(baseCwd) ? "workspace" : "user" });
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

  registerGuardedTool(pi, {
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
    execute: async (_id, params) => {
      const cleanName = basename(String(params.name)).replace(/[^a-zA-Z0-9]/g, "") || "customSkill";
      const skillDir = resolveToolPath(baseCwd, join(".agents", "skills", cleanName));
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
