/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeStorage, openStorage } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { BrainAgentController } from "../../../../node/brain/controller/agentController";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { buildCodeModeDeclarations, runWorkspaceCodeMode } from "../../../../node/brain/tools/codeModeTool";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P2.5 QuickJS-WASM Sandboxed Code Mode", () => {
  it("executes multi-step workspace inspection in 1 sandboxed turn and exposes TypeScript stubs", async () => {
    const parent = makeTempDir("app-cm-");
    const repo = join(parent, "repo");
    mkdirSync(join(repo, "src"), { recursive: true });
    writeFileSync(join(repo, "src", "alpha.ts"), "export const tokenA = 'hello';\nexport const line2 = 42;\n", "utf8");
    writeFileSync(join(repo, "src", "beta.ts"), "export const tokenB = 'world';\n", "utf8");

    const decls = buildCodeModeDeclarations(repo);
    expect(decls).toContain("readFile");
    expect(decls).toContain("searchText");

    const res = await runWorkspaceCodeMode({
      baseCwd: repo,
      code: `
        const entries = await tools.listDir({ path: "src" });
        const matches = await tools.searchText({ query: "token", path: "src" });
        const first = await tools.readFile({ path: "src/alpha.ts", startLine: 1, endLine: 1 });
        console.log("scanned:" + entries.length);
        return { files: entries.map((e) => e.name).sort(), matchCount: matches.length, firstLine: first.content };
      `,
    });

    expect(res.ok).toBe(true);
    expect(res.calls.length).toBe(3);
    expect(res.output.some((item) => item.type === "text" && item.text.includes("scanned:2"))).toBe(true);
    expect(res.value).toEqual({
      files: ["alpha.ts", "beta.ts"],
      matchCount: 2,
      firstLine: "export const tokenA = 'hello';",
    });
  });

  it("blocks filesystem escapes, .env sensitivity reads, Node/network globals, infinite loops, and call-budget floods", async () => {
    const parent = makeTempDir("app-cm-sec-");
    const repo = join(parent, "repo");
    mkdirSync(repo, { recursive: true });
    writeFileSync(join(parent, "secret.txt"), "TOP_SECRET_OUTSIDE\n", "utf8");
    writeFileSync(join(repo, ".env"), "OPENAI_API_KEY=sk-secret\n", "utf8");

    // 1. Node & Web globals are absent inside QuickJS-WASM
    const envProbe = await runWorkspaceCodeMode({
      baseCwd: repo,
      code: `return { req: typeof require, proc: typeof process, ftc: typeof fetch };`,
    });
    expect(envProbe.ok).toBe(true);
    expect(envProbe.value).toEqual({ req: "undefined", proc: "undefined", ftc: "undefined" });

    // 2. Path traversal outside repo rejected
    const escapeRes = await runWorkspaceCodeMode({
      baseCwd: repo,
      code: `return await tools.readFile({ path: "../secret.txt" });`,
    });
    expect(escapeRes.ok).toBe(false);
    expect(escapeRes.error).toMatch(/escapes|outside workspace/i);

    // 3. .env sensitive file blocked by shield rules
    const envRead = await runWorkspaceCodeMode({
      baseCwd: repo,
      code: `return await tools.readFile({ path: ".env" });`,
    });
    expect(envRead.ok).toBe(false);
    expect(envRead.error).toMatch(/blocked by workspace ignore|sensitivity/i);

    // 4. Infinite CPU loop halted by interruptBudget
    const loopRes = await runWorkspaceCodeMode({
      baseCwd: repo,
      interruptBudget: 2_000,
      code: `while (true) {}`,
    });
    expect(loopRes.ok).toBe(false);
    expect(loopRes.error).toMatch(/timeout/i);

    // 5. Call budget cap enforced
    const budgetRes = await runWorkspaceCodeMode({
      baseCwd: repo,
      maxHostCalls: 2,
      code: `
        await tools.listDir({});
        await tools.listDir({});
        await tools.listDir({});
        return "done";
      `,
    });
    expect(budgetRes.ok).toBe(false);
    expect(budgetRes.error).toMatch(/maximum host tool call budget/i);
  });

  it("registers codeMode on BrainAgentController cleanly", async () => {
    const dir = makeTempDir("app-cm-ctrl-");
    const opened = await openStorage({ filePath: join(dir, "brain.sqlite"), appVersion: "test" });
    try {
      const controller = new BrainAgentController({
        storage: createBrainStorageFromDriver(opened.driver),
      });
      const registered = new Map<string, { name: string }>();
      const fakePi = {
        registerTool(def: { name: string }) {
          registered.set(def.name, def);
        },
        on() {
          // noop
        },
      } as unknown as ExtensionAPI;

      controller.registerExtension(fakePi, dir);
      expect(registered.has("codeMode")).toBe(true);
    } finally {
      closeStorage(opened);
    }
  });
});
