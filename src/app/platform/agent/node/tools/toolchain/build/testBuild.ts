/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { loadWorkspaceIgnore, resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import { runToolchainCommand } from "./exec";

const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$|_test\.(py|go|rs)$|^test_.*\.py$/i;

function detectPackageRunner(cwd: string): "pnpm" | "npm" | "yarn" | "bun" {
  if (existsSync(join(cwd, "pnpm-lock.yaml"))) return process.platform === "win32" ? ("pnpm.cmd" as "pnpm") : "pnpm";
  if (existsSync(join(cwd, "yarn.lock"))) return "yarn";
  if (existsSync(join(cwd, "bun.lockb")) || existsSync(join(cwd, "bun.lock"))) return "bun";
  return process.platform === "win32" ? ("npm.cmd" as "npm") : "npm";
}

export function registerTestAndBuildTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "testFind",
    label: "Discover test suites",
    description: "Discover test files (Vitest, Jest, Playwright, Cargo, Pytest) and package test scripts in the workspace.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "Directory to scan (defaults to workspace root)" },
        limit: { type: "number", description: "Max test files to list (default 200)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const rootDir = resolveToolPath(activeCwd, params.directory);
      const limit = Math.max(1, Math.min(500, Number(params.limit ?? 200)));
      const ig = loadWorkspaceIgnore(activeCwd);
      const found: string[] = [];

      async function walk(dir: string): Promise<void> {
        if (found.length >= limit) return;
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (found.length >= limit) break;
          const abs = join(dir, entry.name);
          const rel = relative(activeCwd, abs).replace(/\\/g, "/");
          if (rel && !rel.startsWith("..") && ig.ignores(entry.isDirectory() ? `${rel}/` : rel)) continue;
          if (entry.isDirectory()) await walk(abs);
          else if (TEST_FILE_RE.test(entry.name)) found.push(rel || abs);
        }
      }

      await walk(rootDir);
      let scripts: Record<string, string> = {};
      const pkgPath = join(activeCwd, "package.json");
      if (existsSync(pkgPath)) {
        try {
          const pkg = JSON.parse(readFileSyncNoThrow(pkgPath)) as { scripts?: Record<string, string> };
          for (const [k, v] of Object.entries(pkg.scripts ?? {})) {
            if (/test|vitest|jest|playwright/i.test(k)) scripts[k] = v;
          }
        } catch {
          // Ignore malformed package.json
        }
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ testScripts: scripts, count: found.length, files: found }, null, 2),
          },
        ],
        details: { ok: true, count: found.length, files: found, scripts },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "testRun",
    label: "Run test suite",
    description: "Run Vitest, Jest, Cargo test, Pytest, or Playwright tests for targeted files or filters.",
    access: "exec",
    timeoutMs: 120_000,
    parameters: {
      type: "object",
      properties: {
        runner: { type: "string", enum: ["auto", "vitest", "jest", "playwright", "cargo", "pytest"], description: "Test runner (default auto)" },
        target: { type: "string", description: "Optional test file path or filter" },
        cwd: { type: "string", description: "Working directory (defaults to workspace root)" },
      },
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const runner = String(params.runner ?? "auto");
      const target = typeof params.target === "string" && params.target.trim() ? params.target.trim() : undefined;
      let cmd = "";
      let args: string[] = [];

      if (runner === "cargo" || (runner === "auto" && existsSync(join(cwd, "Cargo.toml")) && !existsSync(join(cwd, "package.json")))) {
        cmd = "cargo";
        args = ["test", ...(target ? [target] : [])];
      } else if (runner === "pytest" || (runner === "auto" && (existsSync(join(cwd, "pytest.ini")) || existsSync(join(cwd, "pyproject.toml"))) && !existsSync(join(cwd, "package.json")))) {
        cmd = "pytest";
        args = target ? [target] : [];
      } else if (runner === "playwright") {
        cmd = "npx";
        args = ["playwright", "test", ...(target ? [target] : [])];
      } else if (runner === "jest") {
        cmd = "npx";
        args = ["jest", ...(target ? [target] : [])];
      } else if (runner === "vitest" || existsSync(join(cwd, "node_modules/vitest/vitest.mjs"))) {
        cmd = "node";
        args = [join(cwd, "node_modules/vitest/vitest.mjs"), "run", ...(target ? [target] : [])];
      } else {
        cmd = detectPackageRunner(cwd);
        args = ["test", ...(target ? ["--", target] : [])];
      }

      const res = await runToolchainCommand(cmd, args, cwd, 120_000, signal);
      const output = [res.stdout, res.stderr].filter(Boolean).join("\n");
      return {
        content: [{ type: "text", text: `Exit ${res.exitCode} (${res.durationMs}ms):\n${output}` }],
        details: { ok: res.exitCode === 0, exitCode: res.exitCode, durationMs: res.durationMs },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "covRead",
    label: "Analyze test coverage",
    description: "Parse coverage/coverage-summary.json (Istanbul/V8) to highlight files with low line or branch coverage.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        reportPath: { type: "string", description: "Optional path to coverage-summary.json" },
        thresholdPct: { type: "number", description: "Highlight files below this percentage (default 80)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const reportPath = params.reportPath
        ? resolveToolPath(activeCwd, params.reportPath)
        : join(activeCwd, "coverage", "coverage-summary.json");
      if (!existsSync(reportPath)) {
        return {
          content: [{ type: "text", text: `Coverage report not found at ${reportPath}. Run tests with --coverage first.` }],
          details: { ok: false, reportPath },
        };
      }
      const threshold = Number(params.thresholdPct ?? 80);
      const data = JSON.parse(await readFile(reportPath, "utf8")) as Record<
        string,
        { lines?: { pct?: number }; branches?: { pct?: number }; functions?: { pct?: number } }
      >;
      const lowFiles = Object.entries(data)
        .filter(([file]) => file !== "total")
        .map(([file, m]) => ({
          file,
          linesPct: m.lines?.pct ?? 100,
          branchesPct: m.branches?.pct ?? 100,
          functionsPct: m.functions?.pct ?? 100,
        }))
        .filter((f) => f.linesPct < threshold || f.branchesPct < threshold)
        .sort((a, b) => a.linesPct - b.linesPct);

      return {
        content: [{ type: "text", text: JSON.stringify({ total: data.total, lowCoverageCount: lowFiles.length, lowFiles: lowFiles.slice(0, 50) }, null, 2) }],
        details: { ok: true, lowCoverageCount: lowFiles.length, total: data.total },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "buildRun",
    label: "Run project build",
    description: "Run project build script (package.json build, tsc, electron-vite, or cargo build).",
    access: "exec",
    timeoutMs: 180_000,
    parameters: {
      type: "object",
      properties: {
        script: { type: "string", description: "Optional npm/pnpm script name (default 'build')" },
        cwd: { type: "string", description: "Working directory (defaults to workspace root)" },
      },
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const script = typeof params.script === "string" && params.script.trim() ? params.script.trim() : "build";
      let cmd: string;
      let args: string[];
      if (existsSync(join(cwd, "package.json"))) {
        cmd = detectPackageRunner(cwd);
        args = ["run", script];
      } else if (existsSync(join(cwd, "Cargo.toml"))) {
        cmd = "cargo";
        args = ["build"];
      } else {
        throw new Error(`No recognizable build manifest found in ${cwd}`);
      }
      const res = await runToolchainCommand(cmd, args, cwd, 180_000, signal);
      return {
        content: [{ type: "text", text: `Build exit ${res.exitCode} (${res.durationMs}ms):\n${[res.stdout, res.stderr].filter(Boolean).join("\n")}` }],
        details: { ok: res.exitCode === 0, exitCode: res.exitCode, durationMs: res.durationMs },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "lintCheck",
    label: "Run linter diagnostics",
    description: "Run ESLint, Clippy, or package lint script to collect code quality diagnostics.",
    access: "exec",
    timeoutMs: 120_000,
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "Optional file or directory to lint" },
        cwd: { type: "string", description: "Working directory (defaults to workspace root)" },
      },
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const target = typeof params.target === "string" && params.target.trim() ? params.target.trim() : undefined;
      let cmd = "npx";
      let args: string[] = ["eslint", ...(target ? [target] : ["."])];
      if (!existsSync(join(cwd, "package.json")) && existsSync(join(cwd, "Cargo.toml"))) {
        cmd = "cargo";
        args = ["clippy", "--message-format=short"];
      } else if (existsSync(join(cwd, "node_modules/eslint/bin/eslint.js"))) {
        cmd = "node";
        args = [join(cwd, "node_modules/eslint/bin/eslint.js"), ...(target ? [target] : ["."])];
      }
      const res = await runToolchainCommand(cmd, args, cwd, 120_000, signal);
      return {
        content: [{ type: "text", text: `Lint exit ${res.exitCode}:\n${[res.stdout, res.stderr].filter(Boolean).join("\n") || "No lint issues found."}` }],
        details: { ok: res.exitCode === 0, exitCode: res.exitCode },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "lintFix",
    label: "Auto-fix lint issues",
    description: "Run ESLint --fix or cargo clippy --fix on targeted files cleanly.",
    access: "write",
    timeoutMs: 120_000,
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "File or directory path to auto-fix" },
      },
      required: ["target"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const target = resolveToolPath(activeCwd, String(params.target).trim());
      const cmd = existsSync(join(activeCwd, "node_modules/eslint/bin/eslint.js")) ? "node" : "npx";
      const args =
        cmd === "node"
          ? [join(activeCwd, "node_modules/eslint/bin/eslint.js"), "--fix", target]
          : ["eslint", "--fix", target];
      const res = await runToolchainCommand(cmd, args, activeCwd, 120_000, signal);
      return {
        content: [{ type: "text", text: `Lint fix exit ${res.exitCode}:\n${[res.stdout, res.stderr].filter(Boolean).join("\n") || "Clean after auto-fix."}` }],
        details: { ok: res.exitCode === 0, exitCode: res.exitCode, target },
      };
    },
  });
}

function readFileSyncNoThrow(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "{}";
  }
}
