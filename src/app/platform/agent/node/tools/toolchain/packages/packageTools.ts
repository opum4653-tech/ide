/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import YAML from "yaml";
import { resolveActiveCwd, resolveToolPath } from "../../fs/workspace/paths";
import { registerGuardedTool } from "../../common/toolSafety";
import { runToolchainCommand } from "../build/exec";

function detectPkgBin(cwd: string): string {
  if (existsSync(join(cwd, "pnpm-lock.yaml"))) return process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  if (existsSync(join(cwd, "yarn.lock"))) return "yarn";
  if (existsSync(join(cwd, "bun.lockb")) || existsSync(join(cwd, "bun.lock"))) return "bun";
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

export function registerPackageTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "pkgInfo",
    label: "Inspect dependencies",
    description: "Inspect declared dependencies, devDependencies, engines, and scripts from package.json / Cargo.toml.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        directory: { type: "string", description: "Target directory (defaults to workspace root)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const dir = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.directory);
      const summary: Record<string, unknown> = { directory: dir };
      const pkgPath = join(dir, "package.json");
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(await readFile(pkgPath, "utf8")) as Record<string, unknown>;
        summary.nodePackage = {
          name: pkg.name,
          version: pkg.version,
          packageManager: pkg.packageManager,
          scripts: Object.keys((pkg.scripts as Record<string, string>) ?? {}),
          dependencies: pkg.dependencies ?? {},
          devDependencies: pkg.devDependencies ?? {},
        };
      }
      const cargoPath = join(dir, "Cargo.toml");
      if (existsSync(cargoPath)) {
        summary.cargoToml = await readFile(cargoPath, "utf8");
      }
      return {
        content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
        details: { ok: true, ...summary },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "pkgOutdated",
    label: "Check outdated packages",
    description: "Check outdated npm/pnpm dependencies without modifying lockfiles.",
    access: "network",
    timeoutMs: 45_000,
    parameters: {
      type: "object",
      properties: {
        cwd: { type: "string", description: "Target directory (defaults to workspace root)" },
      },
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const cmd = detectPkgBin(cwd);
      const res = await runToolchainCommand(cmd, ["outdated"], cwd, 45_000, signal);
      return {
        content: [{ type: "text", text: [res.stdout, res.stderr].filter(Boolean).join("\n") || "All packages up to date." }],
        details: { ok: true, exitCode: res.exitCode },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "pkgInstall",
    label: "Install or remove package",
    description: "Install or remove a package dependency via pnpm, npm, yarn, or cargo.",
    access: "exec",
    timeoutMs: 120_000,
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add", "remove"], description: "Add or remove package" },
        packageName: { type: "string", description: "Package name (optionally with version)" },
        dev: { type: "boolean", description: "Install as devDependency (-D)" },
        cwd: { type: "string", description: "Target directory" },
      },
      required: ["action", "packageName"],
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const action = params.action === "remove" ? "remove" : "add";
      const pkgName = String(params.packageName).trim();
      if (!pkgName) throw new Error("packageName is required.");
      const cmd = existsSync(join(cwd, "package.json")) ? detectPkgBin(cwd) : existsSync(join(cwd, "Cargo.toml")) ? "cargo" : detectPkgBin(cwd);
      const args =
        cmd === "cargo"
          ? [action === "remove" ? "remove" : "add", pkgName]
          : action === "remove"
            ? ["remove", pkgName]
            : ["add", ...(params.dev ? ["-D"] : []), pkgName];
      const res = await runToolchainCommand(cmd, args, cwd, 120_000, signal);
      return {
        content: [{ type: "text", text: `Exit ${res.exitCode}:\n${[res.stdout, res.stderr].filter(Boolean).join("\n")}` }],
        details: { ok: res.exitCode === 0, exitCode: res.exitCode, action, packageName: pkgName },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "pkgAudit",
    label: "Security vulnerability audit",
    description: "Run pnpm/npm dependency security vulnerability audit cleanly.",
    access: "network",
    timeoutMs: 45_000,
    parameters: {
      type: "object",
      properties: {
        cwd: { type: "string", description: "Target directory (defaults to workspace root)" },
      },
    },
    execute: async (_id, params, signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const cmd = detectPkgBin(cwd);
      const res = await runToolchainCommand(cmd, ["audit"], cwd, 45_000, signal);
      return {
        content: [{ type: "text", text: [res.stdout, res.stderr].filter(Boolean).join("\n") || "Audit completed." }],
        details: { ok: res.exitCode === 0, exitCode: res.exitCode },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "monoGraph",
    label: "Monorepo workspace graph",
    description: "Inspect monorepo workspace packages and internal workspace:* dependency edges.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        cwd: { type: "string", description: "Workspace root (defaults to workspace root)" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const cwd = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.cwd);
      const patterns: string[] = [];
      const pnpmWs = join(cwd, "pnpm-workspace.yaml");
      if (existsSync(pnpmWs)) {
        const doc = YAML.parse(await readFile(pnpmWs, "utf8")) as { packages?: string[] } | null;
        if (Array.isArray(doc?.packages)) patterns.push(...doc.packages);
      } else if (existsSync(join(cwd, "package.json"))) {
        const rootPkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8")) as { workspaces?: string[] };
        if (Array.isArray(rootPkg.workspaces)) patterns.push(...rootPkg.workspaces);
      }

      const packages: Array<{ name: string; dir: string; internalDeps: string[] }> = [];
      async function scanPattern(pat: string): Promise<void> {
        const clean = pat.replace(/\/\*+$/, "").replace(/^\.\//, "");
        const candidateDir = join(cwd, clean);
        if (!existsSync(candidateDir)) return;
        const pkgFile = join(candidateDir, "package.json");
        if (existsSync(pkgFile)) {
          const pkg = JSON.parse(await readFile(pkgFile, "utf8")) as {
            name?: string;
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
          };
          const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
          const internalDeps = Object.entries(allDeps)
            .filter(([k, v]) => String(v).startsWith("workspace:") || k.startsWith("@app/"))
            .map(([k]) => k);
          packages.push({ name: pkg.name ?? clean, dir: clean, internalDeps });
          return;
        }
        if (pat.endsWith("*")) {
          const entries = await readdir(candidateDir, { withFileTypes: true }).catch(() => []);
          for (const e of entries) {
            if (e.isDirectory()) await scanPattern(`${clean}/${e.name}`);
          }
        }
      }

      for (const pat of patterns) {
        await scanPattern(pat);
      }
      return {
        content: [{ type: "text", text: JSON.stringify({ patterns, count: packages.length, packages }, null, 2) }],
        details: { ok: true, count: packages.length, packages },
      };
    },
  });
}
