/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { lstat, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import ignore from "ignore";
import { wrapIpcHandler } from "./wrap";
import { recordValue, requiredString, stringValue } from "./validation";

const SENSITIVE_PATTERN = /(?:^|\/)(\.env(?:\.[^/]+)?|id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx|keystore))$/iu;

export function registerIgnoreIpc(deps: {
  getTrustedRoot: () => string | null;
  isTrustedCwd: (cwd: string) => Promise<boolean>;
}): void {
  const resolveCwd = async () => {
    const cwd = deps.getTrustedRoot();
    if (!cwd) throw new Error("No active workspace directory.");
    const trusted = await deps.isTrustedCwd(cwd);
    if (!trusted) throw new Error(`Workspace is not trusted: ${cwd}`);
    return resolve(cwd);
  };

  wrapIpcHandler("workspace:ignore-read", async () => {
    const cwd = await resolveCwd();
    const appPath = join(cwd, ".appignore");
    const cursorPath = join(cwd, ".cursorignore");
    const filePath = existsSync(appPath) ? appPath : (existsSync(cursorPath) ? cursorPath : appPath);
    const content = await readFile(filePath, "utf8").catch(() => "# Patterns ignored by App indexing and AI context\nnode_modules/\ndist/\n.git/\n*.log\n");
    return { path: filePath, content };
  });

  wrapIpcHandler("workspace:ignore-write", async (_e, args: unknown) => {
    const cwd = await resolveCwd();
    const input = recordValue(args, "ignore write payload");
    const content = stringValue(input.content, "content");
    const targetPath = join(cwd, ".appignore");
    await writeFile(targetPath, content, "utf8");
    return { path: targetPath, saved: true };
  });

  wrapIpcHandler("workspace:ignore-files", async (_e, args?: unknown) => {
    const cwd = await resolveCwd();
    const input = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
    const limit = typeof input.limit === "number" ? Math.min(1000, Math.max(10, input.limit)) : 300;
    const rawIgnore = await readFile(join(cwd, ".appignore"), "utf8").catch(async () =>
      readFile(join(cwd, ".cursorignore"), "utf8").catch(() => ""),
    );
    const gitIgnore = await readFile(join(cwd, ".gitignore"), "utf8").catch(() => "");
    const ig = ignore();
    ig.add(["node_modules/", ".git/", "dist/"]);
    if (gitIgnore) ig.add(gitIgnore);
    if (rawIgnore) ig.add(rawIgnore);

    const included: string[] = [];
    const excluded: string[] = [];
    const walk = async (dir: string, depth: number) => {
      if (depth > 5 || included.length >= limit) return;
      const dirents = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of dirents) {
        if (included.length >= limit) break;
        const full = join(dir, entry.name);
        const rel = relative(cwd, full).replace(/\\/g, "/");
        if (!rel) continue;
        const stats = await lstat(full).catch(() => null);
        if (stats?.isSymbolicLink()) {
          excluded.push(rel);
          continue;
        }
        const checkPath = entry.isDirectory() ? `${rel}/` : rel;
        if (ig.ignores(checkPath) || SENSITIVE_PATTERN.test(rel)) {
          if (excluded.length < 150) excluded.push(rel);
          continue;
        }
        if (entry.isDirectory()) {
          await walk(full, depth + 1);
        } else {
          included.push(rel);
        }
      }
    };
    await walk(cwd, 0);
    return { cwd, included, excluded };
  });

  wrapIpcHandler("workspace:ignore-test", async (_e, args: unknown) => {
    const cwd = await resolveCwd();
    const input = recordValue(args, "ignore test payload");
    const target = requiredString(input.path, "path").replace(/\\/g, "/").replace(/^\/+/u, "");
    const rawIgnore = await readFile(join(cwd, ".appignore"), "utf8").catch(async () =>
      readFile(join(cwd, ".cursorignore"), "utf8").catch(() => ""),
    );
    const gitIgnore = await readFile(join(cwd, ".gitignore"), "utf8").catch(() => "");
    const ig = ignore();
    if (gitIgnore) ig.add(gitIgnore);
    if (rawIgnore) ig.add(rawIgnore);
    const ignored = ig.ignores(target);
    const shielded = SENSITIVE_PATTERN.test(target);
    return {
      path: target,
      ignored: ignored || shielded,
      reason: shielded ? "Sensitive Credential File Shield" : (ignored ? "Matched .gitignore / .appignore rule" : "Included"),
    };
  });
}
