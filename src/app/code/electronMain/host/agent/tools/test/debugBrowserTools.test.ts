/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  resetAgentRuntimeConfigCacheForTest,
  updateAgentRuntimeConfig,
} from "../../mainAgent/core/agentRuntimeConfig";
import { resetExecutionScopeCacheForTest } from "../../../core/executionScope";
import appDebugTools from "../debug";
import { disposeAllDebugTargets } from "../debug/cdpClient";
import { BROWSER_TOOL_NAMES, registerUnifiedBrowserTools } from "../browser";

type ToolExec = (
  id: string,
  params: Record<string, unknown>,
) => Promise<{ content: Array<{ type: string; text: string }>; details: Record<string, unknown> }>;

function collectTools(factory: (pi: ExtensionAPI) => void): Map<string, { execute: ToolExec }> {
  const tools = new Map<string, { execute: ToolExec }>();
  const fakePi = {
    registerTool: (def: { name: string; execute: ToolExec }) => {
      tools.set(def.name, def);
    },
  } as unknown as ExtensionAPI;
  factory(fakePi);
  return tools;
}

describe("Debug/Forensics and Unified Electron Browser extensions", () => {
  const dirs: string[] = [];
  const previousAgentDir = process.env.APP_AGENT_DIR;

  function makeTmpDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "app-wavec-"));
    dirs.push(dir);
    return dir;
  }

  beforeEach(() => {
    const agentDir = makeTmpDir();
    process.env.APP_AGENT_DIR = agentDir;
    resetAgentRuntimeConfigCacheForTest(join(agentDir, "settings.sqlite"));
    resetExecutionScopeCacheForTest(join(agentDir, "settings.sqlite"));
    updateAgentRuntimeConfig({
      browserProtection: false,
      browserAutomationMode: "browser_tab",
    });
  });

  afterEach(async () => {
    disposeAllDebugTargets();
    resetAgentRuntimeConfigCacheForTest(null);
    resetExecutionScopeCacheForTest(null);
    if (previousAgentDir === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = previousAgentDir;
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      try {
        rmSync(d, { recursive: true, force: true });
      } catch {
        // Windows may keep the SQLite test database locked until process exit.
      }
    }
  });

  it("executes debug & forensics tools against real runtime, stack traces, logs, and HTTP", async () => {
    const root = makeTmpDir();
    const srcFile = join(root, "sample.ts");
    const logFile = join(root, "app.log");
    writeFileSync(srcFile, "const a = 1;\nthrow new Error('boom');\n", "utf8");
    writeFileSync(logFile, "INFO boot\nERROR crashed at line 2\nWARN retry\n", "utf8");

    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address() as { port: number };

    try {
      const tools = collectTools(appDebugTools({ cwd: root }));
      expect([...tools.keys()].sort()).toEqual([
        "cpuProf",
        "crashBundle",
        "dbgAttach",
        "dbgBreak",
        "dbgEval",
        "dbgStack",
        "dbgStep",
        "heapSnap",
        "httpProbe",
        "logTail",
        "stackParse",
      ]);

      const tail = await tools.get("logTail")!.execute("1", { path: "app.log", pattern: "ERROR" });
      expect(tail.content[0]!.text).toContain("crashed at line 2");

      const parsed = await tools.get("stackParse")!.execute("2", {
        stacktrace: `Error: boom\n    at main (${srcFile}:2:7)`,
      });
      expect(parsed.details.count).toBe(1);
      expect(parsed.content[0]!.text).toContain("throw new Error('boom')");

      const heap = await tools.get("heapSnap")!.execute("3", {});
      expect(Number(heap.details.heapUsedMB)).toBeGreaterThan(0);

      const cpu = await tools.get("cpuProf")!.execute("4", { durationMs: 120 });
      expect(cpu.details.ok).toBe(true);

      const probe = await tools.get("httpProbe")!.execute("5", { url: `http://127.0.0.1:${addr.port}/health` });
      expect(probe.details.ok).toBe(true);
      expect(probe.details.status).toBe(200);

      const bundle = await tools.get("crashBundle")!.execute("6", {});
      expect(bundle.details.ok).toBe(true);
    } finally {
      server.close();
    }
  });

  it("registers browserAgent on Main Agent and all 45 internal Chromium tools for browser sub-agent", async () => {
    const dispatched: Array<{ action: string; params: Record<string, unknown> }> = [];
    const { default: appBrowserToolsExtension, BROWSER_AGENT_TOOL_NAME } = await import("../browser");

    const mainTools = collectTools(
      appBrowserToolsExtension({
        subagentExecutor: async (req) => ({
          ok: true,
          goal: req.goal,
          url: req.url ?? "https://example.test",
          title: "Example",
          summary: "Done",
          steps: [],
          consoleErrors: [],
          pageErrors: [],
          failedRequests: [],
        }),
      }),
    );
    expect([...mainTools.keys()]).toEqual([BROWSER_AGENT_TOOL_NAME]);
    const agentRes = await mainTools.get(BROWSER_AGENT_TOOL_NAME)!.execute("0", { goal: "Check page" });
    expect(agentRes.details.ok).toBe(true);

    const tools = new Map<string, ReturnType<typeof collectTools> extends Map<string, infer V> ? V : never>();
    registerUnifiedBrowserTools(
      {
        registerTool(def: { name: string }) {
          tools.set(def.name, def as never);
        },
      } as unknown as ExtensionAPI,
      async (action, params) => {
        dispatched.push({ action, params });
        return { ok: true, action, url: params.url ?? "https://example.test" };
      },
    );

    expect(tools.size).toBe(48);
    expect([...tools.keys()].sort()).toEqual([...BROWSER_TOOL_NAMES].sort());

    const nav = await tools.get("browser_navigate")!.execute("1", { url: "https://example.test" });
    expect(nav.details.ok).toBe(true);
    const snap = await tools.get("browser_get_snapshot")!.execute("2", {});
    expect(snap.details.ok).toBe(true);
    expect(dispatched.map((d) => d.action)).toEqual(["browser_navigate", "browser_get_snapshot"]);
  });
});
