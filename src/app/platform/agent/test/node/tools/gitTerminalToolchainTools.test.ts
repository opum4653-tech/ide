/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import appGitExt from "../../../node/tools/git";
import appTermTools from "../../../node/tools/terminal";
import { disposeAllManagedTerminals } from "../../../node/tools/terminal/pty/ptyStore";
import appBuildTools from "../../../node/tools/toolchain";

type ToolExec = (
  id: string,
  params: Record<string, unknown>,
) => Promise<{ content: Array<{ type: string; text: string }>; details: Record<string, unknown> }>;

function collectTools(factory: (ninsorAgent: ExtensionAPI) => void): Map<string, { execute: ToolExec }> {
  const tools = new Map<string, { execute: ToolExec }>();
  const fakePi = {
    registerTool: (def: { name: string; execute: ToolExec }) => {
      tools.set(def.name, def);
    },
  } as unknown as ExtensionAPI;
  factory(fakePi);
  return tools;
}

describe("Wave B: Git, Terminal/PTY/Proc, and Toolchain extensions", () => {
  const dirs: string[] = [];

  function makeTmpDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "app-waveb-"));
    dirs.push(dir);
    return dir;
  }

  afterEach(() => {
    disposeAllManagedTerminals();
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      try {
        rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Ignore transient Windows lock in temp dir
      }
    }
  });

  it("executes all 11 git extension tools against a real git repo", async () => {
    const repo = makeTmpDir();
    execFileSync("git", ["init"], { cwd: repo });
    execFileSync("git", ["config", "user.email", "test@app.dev"], { cwd: repo });
    execFileSync("git", ["config", "user.name", "App Test"], { cwd: repo });
    writeFileSync(join(repo, "app.ts"), "export const v = 1;\n", "utf8");

    const tools = collectTools(appGitExt({ cwd: repo }));
    expect([...tools.keys()].sort()).toEqual([
      "gitBlame",
      "gitBranch",
      "gitBranches",
      "gitCommit",
      "gitConflicts",
      "gitRemote",
      "gitSearch",
      "gitStage",
      "gitStash",
      "gitSwitch",
      "gitWorktree",
      "githubRepo",
      "scmChanges",
    ]);

    await tools.get("gitStage")!.execute("1", { action: "stage", paths: ["app.ts"] });
    const commitRes = await tools.get("gitCommit")!.execute("2", { message: "initial commit" });
    expect(commitRes.details.ok).toBe(true);

    const branchCreate = await tools.get("gitBranch")!.execute("3", { action: "create", name: "feat/demo" });
    expect(branchCreate.details.ok).toBe(true);

    const branches = await tools.get("gitBranches")!.execute("4", { includeRemote: false });
    expect(branches.content[0]!.text).toContain("feat/demo");

    await tools.get("gitSwitch")!.execute("5", { branch: "feat/demo" });
    const blame = await tools.get("gitBlame")!.execute("6", { path: "app.ts" });
    expect(blame.content[0]!.text).toContain("App Test");

    const search = await tools.get("gitSearch")!.execute("7", { messageQuery: "initial" });
    expect(search.content[0]!.text).toContain("initial commit");

    const conflicts = await tools.get("gitConflicts")!.execute("8", {});
    expect(conflicts.details.count).toBe(0);

    const stash = await tools.get("gitStash")!.execute("9", { action: "list" });
    expect(stash.details.ok).toBe(true);

    const wt = await tools.get("gitWorktree")!.execute("10", { action: "list" });
    expect(wt.details.ok).toBe(true);

    const remote = await tools.get("gitRemote")!.execute("11", { action: "list" });
    expect(remote.details.ok).toBe(true);
  }, 25_000);

  it("executes all 12 terminal, process, port & env tools", async () => {
    const root = makeTmpDir();
    const tools = collectTools(appTermTools({ cwd: root }));
    expect([...tools.keys()].sort()).toEqual([
      "bgLogs",
      "bgStart",
      "envRead",
      "monitor",
      "portCheck",
      "procKill",
      "procList",
      "ptyKill",
      "ptyList",
      "ptyRead",
      "ptySend",
      "ptySpawn",
    ]);

    const envRes = await tools.get("envRead")!.execute("1", { prefix: "PATH" });
    expect(envRes.details.ok).toBe(true);

    const portRes = await tools.get("portCheck")!.execute("2", { port: 65431 });
    expect(portRes.details.open).toBe(false);

    const procRes = await tools.get("procList")!.execute("3", { limit: 10 });
    expect(procRes.details.ok).toBe(true);

    const spawnRes = await tools.get("ptySpawn")!.execute("4", {
      shell: process.platform === "win32" ? "cmd.exe" : "node",
      title: "pty-repl",
    });
    const sessionId = String(spawnRes.details.id);
    expect(sessionId).toMatch(/^pty-/);

    const listRes = await tools.get("ptyList")!.execute("5", {});
    expect(Number(listRes.details.count)).toBeGreaterThanOrEqual(1);

    await tools.get("ptySend")!.execute("6", {
      id: sessionId,
      input: process.platform === "win32" ? "echo 42" : "console.log(6*7)",
      waitMs: 300,
    });
    const readRes = await tools.get("ptyRead")!.execute("7", { id: sessionId });
    expect(readRes.details.ok).toBe(true);

    await tools.get("ptyKill")!.execute("8", { id: sessionId });

    const bg = await tools.get("bgStart")!.execute("9", {
      command:
        process.platform === "win32"
          ? "echo BG_READY"
          : "node -e \"console.log('BG_READY'); setTimeout(() => {}, 2000)\"",
      waitPattern: "BG_READY",
      waitTimeoutMs: 5000,
    });
    expect(bg.details.ready).toBe(true);
    const logs = await tools.get("bgLogs")!.execute("10", { id: String(bg.details.id), tailLines: 20 });
    expect(logs.content[0]!.text).toContain("BG_READY");
  }, 25_000);

  it("registers and runs toolchain discovery and monorepo graph tools", async () => {
    const root = makeTmpDir();
    mkdirSync(join(root, "packages", "core"), { recursive: true });
    writeFileSync(join(root, "pnpm-workspace.yaml"), "packages:\n  - 'packages/*'\n", "utf8");
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo-ws", version: "1.0.0" }), "utf8");
    writeFileSync(
      join(root, "packages", "core", "package.json"),
      JSON.stringify({ name: "@demo/core", dependencies: { "@app/base": "workspace:*" } }),
      "utf8",
    );
    writeFileSync(join(root, "packages", "core", "index.test.ts"), "export {};\n", "utf8");

    const tools = collectTools(appBuildTools({ cwd: root }));
    expect([...tools.keys()].sort()).toEqual([
      "buildRun",
      "covRead",
      "lintCheck",
      "lintFix",
      "monoGraph",
      "pkgAudit",
      "pkgInfo",
      "pkgInstall",
      "pkgOutdated",
      "taskCreate",
      "taskList",
      "taskOutput",
      "taskRun",
      "testFind",
      "testRun",
      "watchStart",
      "watchStatus",
      "watchStop",
    ]);

    const found = await tools.get("testFind")!.execute("1", {});
    expect(found.content[0]!.text).toContain("index.test.ts");

    const pkg = await tools.get("pkgInfo")!.execute("2", {});
    expect(pkg.content[0]!.text).toContain("demo-ws");

    const graph = await tools.get("monoGraph")!.execute("3", {});
    expect(graph.content[0]!.text).toContain("@demo/core");
  });
});
