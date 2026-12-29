/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import appDataTools from "../../../node/tools/data";
import appFlowTools from "../../../node/tools/workflow";
import appOrchTools from "../../../node/subagents/orchestration/runtimeIndex";

// The apiCall/gqlCall tools use isBlockedPrivateHttpUrl (from ./data/urlGuard)
// to prevent SSRF against private addresses (127.0.0.1, localhost, RFC1918,
// etc.). Tests spin up a real local HTTP server, so we disable only that guard
// here — production security is unchanged because safeFetch still enforces
// webFetchEnabled + allowlist policy.
vi.mock("../../../node/tools/data/urlGuard", () => ({
  isBlockedPrivateHttpUrl: () => false,
}));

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

describe("Data/SQLite/API, Workflow/Checkpoints, and Orchestration extensions", () => {
  const dirs: string[] = [];

  function makeTmpDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "app-waved-"));
    dirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("executes all 11 Data, SQLite, Config, Regex, Cron, and API tools", async () => {
    const root = makeTmpDir();
    writeFileSync(join(root, "settings.json"), JSON.stringify({ app: { theme: "dark" } }), "utf8");
    writeFileSync(join(root, "tsconfig.jsonc"), '{\n  // strict jsonc comment\n  "compilerOptions": { "strict": true, },\n}\n', "utf8");
    writeFileSync(join(root, ".env"), "PORT=3000\nSECRET_KEY=topsecret\n", "utf8");
    writeFileSync(join(root, ".env.example"), "PORT=3000\nSECRET_KEY=\nAPI_URL=\n", "utf8");

    const server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { ping: "pong", method: req.method } }));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address() as { port: number };

    try {
      const tools = collectTools(appDataTools({ cwd: root }));
      expect([...tools.keys()].sort()).toEqual([
        "apiCall",
        "cfgPatch",
        "cfgQuery",
        "cronNext",
        "dbExec",
        "dbQuery",
        "dbSchema",
        "envCheck",
        "gqlCall",
        "rxTest",
        "sshCheck",
      ]);

      await tools.get("dbExec")!.execute("1", {
        dbPath: "data.sqlite",
        sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT); INSERT INTO notes (title) VALUES ('hello');",
      });
      const schema = await tools.get("dbSchema")!.execute("2", { dbPath: "data.sqlite" });
      expect(schema.content[0]!.text).toContain("notes");

      const query = await tools.get("dbQuery")!.execute("3", { dbPath: "data.sqlite", sql: "SELECT * FROM notes" });
      expect(query.content[0]!.text).toContain("hello");

      await tools.get("cfgPatch")!.execute("4", { file: "settings.json", keyPath: "app.zoom", value: 1.2 });
      const cfg = await tools.get("cfgQuery")!.execute("5", { file: "settings.json", keyPath: "app.zoom" });
      expect(cfg.content[0]!.text.trim()).toBe("1.2");
      const jsoncCfg = await tools.get("cfgQuery")!.execute("5b", { file: "tsconfig.jsonc", keyPath: "compilerOptions.strict" });
      expect(jsoncCfg.content[0]!.text.trim()).toBe("true");

      const env = await tools.get("envCheck")!.execute("6", {});
      expect(env.details.missing).toEqual(["API_URL"]);
      expect(env.content[0]!.text).not.toContain("topsecret");

      const api = await tools.get("apiCall")!.execute("7", { url: `http://127.0.0.1:${addr.port}/ping` });
      expect(api.content[0]!.text).toContain("pong");

      const gql = await tools.get("gqlCall")!.execute("8", {
        endpoint: `http://127.0.0.1:${addr.port}/graphql`,
        query: "{ ping }",
      });
      expect(gql.details.ok).toBe(true);

      const rx = await tools.get("rxTest")!.execute("9", { pattern: "^(\\w+)-(\\d+)$", inputs: ["task-42", "nope"] });
      expect(rx.details.count).toBe(2);

      const cron = await tools.get("cronNext")!.execute("10", { expression: "*/15 * * * *", count: 3 });
      expect(cron.details.valid).toBe(true);

      const ssh = await tools.get("sshCheck")!.execute("11", {});
      expect(ssh.details.ok).toBe(true);
    } finally {
      server.close();
    }
  });

  it("executes all 11 Workflow (Plan, Task, Artifact, Checkpoint, Export) tools", async () => {
    const root = makeTmpDir();
    writeFileSync(join(root, "target.txt"), "v1\n", "utf8");

    const tools = collectTools(appFlowTools({ cwd: root }));
    expect([...tools.keys()].sort()).toEqual([
      "artRead",
      "artWrite",
      "askQuestions",
      "batchTask",
      "ckptDiff",
      "ckptLoad",
      "ckptSave",
      "ctxPin",
      "historyRead",
      "historySearch",
      "inspectContextBreakdown",
      "inspectRunStatus",
      "listUploadedFiles",
      "multiPerspectiveReview",
      "newWorkspace",
      "planGet",
      "planSet",
      "presentFiles",
      "projectMemoryDelete",
      "projectMemoryEdit",
      "projectMemoryList",
      "projectMemoryRead",
      "projectMemoryWrite",
      "projectOnboard",
      "projectSetupInfo",
      "reviewSkillPackage",
      "sendMessage",
      "sessExport",
      "sessFork",
      "sessionSearch",
      "setFocus",
      "switchAgent",
      "taskNote",
      "vscodeApiDocs",
    ]);

    const ctxBreakdown = await tools.get("inspectContextBreakdown")!.execute("ctx-1", {});
    expect(String(ctxBreakdown.content[0]!.text)).toMatch(/brain_unavailable|messageCount/);

    const focusRes = await tools.get("setFocus")!.execute("focus-1", { focus: "Inspecting workflow registry" });
    expect(focusRes.details).toMatchObject({ ok: true, focus: "Inspecting workflow registry" });

    await tools.get("planSet")!.execute("1", { title: "Build Plan", markdown: "# Step 1\n", approved: true });
    const plan = await tools.get("planGet")!.execute("2", {});
    expect(plan.content[0]!.text).toContain("# Step 1");

    await tools.get("artWrite")!.execute("4", { name: "notes.md", content: "verified notes" });
    const art = await tools.get("artRead")!.execute("5", { name: "notes.md" });
    expect(art.content[0]!.text).toBe("verified notes");

    const ckpt = await tools.get("ckptSave")!.execute("6", { label: "before", paths: ["target.txt"] });
    const ckptId = String(ckpt.details.id);
    writeFileSync(join(root, "target.txt"), "v2\n", "utf8");

    const diff = await tools.get("ckptDiff")!.execute("7", { id: ckptId });
    expect(diff.content[0]!.text).toContain("-v1");
    expect(diff.content[0]!.text).toContain("+v2");

    await tools.get("ckptLoad")!.execute("8", { id: ckptId });
    expect(readFileSync(join(root, "target.txt"), "utf8")).toBe("v1\n");

    await tools.get("ctxPin")!.execute("9", { action: "pin", key: "target.txt", note: "baseline" });
    const fork = await tools.get("sessFork")!.execute("10", { branchName: "exp1" });
    expect(fork.details.ok).toBe(true);

    const exp = await tools.get("sessExport")!.execute("11", { summary: "Done" });
    expect(exp.details.ok).toBe(true);
  });

  it("registers and executes Knowledge, Skill, and Orchestration tools", async () => {
    const root = makeTmpDir();
    mkdirSync(join(root, "node_modules", "demoPkg"), { recursive: true });
    writeFileSync(join(root, "srcFile.ts"), "export const agentEngine = true;\n", "utf8");
    writeFileSync(join(root, "node_modules", "demoPkg", "index.d.ts"), "export declare function helloWorld(): void;\n", "utf8");

    const tools = collectTools(appOrchTools({ cwd: root }));
    expect([...tools.keys()].sort()).toEqual([
      "agentCatalog",
      "codeRank",
      "ctxCompact",
      "dtsLookup",
      "multiAgent",
      "skillRead",
      "skillWrite",
      "subRun",
      "subWait",
      "swarmMerge",
      "swarmRun",
      "swarmWorktree",
      "teamList",
      "teamMessage",
      "teamShutdown",
      "teamSpawn",
      "teamTasks",
      "verifyGate",
    ]);

    const rank = await tools.get("codeRank")!.execute("1", { query: "agentEngine" });
    expect(rank.content[0]!.text).toContain("srcFile.ts");

    const dts = await tools.get("dtsLookup")!.execute("2", { packageName: "demoPkg", symbol: "helloWorld" });
    expect(dts.content[0]!.text).toContain("helloWorld");

    await tools.get("skillWrite")!.execute("3", {
      name: "demoSkill",
      description: "Test skill",
      instructions: "# Steps\n1. Run",
    });
    const skill = await tools.get("skillRead")!.execute("4", { name: "demoSkill" });
    expect(skill.content[0]!.text).toContain("# Steps");

    const gate = await tools.get("verifyGate")!.execute("5", {});
    expect(gate.details.ok).toBe(true);

    const escapedGate = await tools.get("verifyGate")!.execute("6", { cwd: "../outside" });
    expect(escapedGate.details.ok).toBe(false);

    const compactRes = await tools.get("ctxCompact")!.execute("7", { thresholdPct: 80 });
    expect(compactRes.details.ok).toBe(true);
  });
});
