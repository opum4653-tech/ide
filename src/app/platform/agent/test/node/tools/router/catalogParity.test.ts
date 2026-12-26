/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ToolInfo } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import { coreToolsForMode, DOMAIN_PACKS } from "../../../../node/tools/router/catalog";
import { createRouterController } from "../../../../node/tools/router/toolSearch";
import { isMemoryRecallToolName } from "@app/agentRpc/stream/agentPhase";

const PI_BUILTINS = new Set([
  "read",
  "edit",
  "write",
  "bash",
  "powershell",
  "grep",
  "find",
  "ls",
]);

const PHANTOM_TOOLS = ["debugSetup", "debugCleanup", "diffReview", "worktreeRace"];

function collectRegisteredToolNames(): Set<string> {
  const roots = [
    join(process.cwd(), "src/app/platform/agent/node"),
    join(process.cwd(), "src/app/code/electronMain/host"),
    join(process.cwd(), "src/app/platform/mcp/node"),
  ];
  const registered = new Set<string>();
  const regRe =
    /register(?:Guarded|TaskAware)?Tool\s*\([^,]*,\s*\{[\s\S]{0,250}?name\s*:\s*["'`]([a-zA-Z0-9_]+)["'`]/g;
  const objRe = /\bname\s*:\s*["']([a-zA-Z0-9_]+)["'][\s\S]{0,220}?\blabel\s*:/g;

  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "test" && entry.name !== "tests") {
          walk(full);
        }
      } else if (
        entry.name.endsWith(".ts") &&
        !entry.name.endsWith(".test.ts") &&
        !entry.name.endsWith(".d.ts")
      ) {
        const src = readFileSync(full, "utf8");
        for (const re of [regRe, objRe]) {
          let match: RegExpExecArray | null;
          while ((match = re.exec(src)) !== null) {
            registered.add(match[1]!);
          }
        }
      }
    }
  };

  for (const root of roots) walk(root);
  // chromeAgent and externalBrowser are registered via their exported constant names
  registered.add("chromeAgent");
  registered.add("externalBrowser");
  return registered;
}

describe("catalogParity contract", () => {
  it("keeps every DOMAIN_PACKS and coreToolsForMode tool backed by a real registered tool", () => {
    const registered = collectRegisteredToolNames();
    const declared = new Set<string>();
    for (const names of Object.values(DOMAIN_PACKS)) {
      for (const n of names) declared.add(n);
    }
    for (const mode of ["agent", "plan", "debug", "ask"] as const) {
      for (const n of coreToolsForMode(mode)) declared.add(n);
    }

    const missing = [...declared]
      .filter((name) => !PI_BUILTINS.has(name) && !registered.has(name))
      .sort();
    expect(missing).toEqual([]);
  });

  it("contains zero references to removed phantom tools in catalog, policy, safety, and intent prompts", () => {
    const files = [
      "src/app/platform/agent/node/tools/router/catalog.ts",
      "src/app/platform/agent/node/tools/common/toolSafety.ts",
      "src/app/platform/agent/node/host/core/agentRuntimePolicy.ts",
      "src/app/code/electronMain/host/context/intentPrompts.ts",
    ];
    for (const rel of files) {
      const text = readFileSync(join(process.cwd(), rel), "utf8");
      for (const phantom of PHANTOM_TOOLS) {
        expect(text, `${rel} must not reference phantom tool ${phantom}`).not.toContain(phantom);
      }
    }
  });

  it("exposes taskManage, artWrite, and artRead directly in agent mode and preserves restored tools on session_start", async () => {
    const agentCore = coreToolsForMode("agent");
    expect(agentCore).toContain("taskManage");
    expect(agentCore).toContain("artWrite");
    expect(agentCore).toContain("artRead");

    const catalog: ToolInfo[] = [
      ...agentCore.map((name) => ({ name, description: name, parameters: {} }) as unknown as ToolInfo),
      { name: "git_diff", description: "Git diff", parameters: {} } as unknown as ToolInfo,
      { name: "dbgAttach", description: "Attach debugger", parameters: {} } as unknown as ToolInfo,
    ];
    const handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();
    let active: string[] = [...agentCore, "git_diff"];

    const pi = {
      registerTool() {},
      getAllTools: () => catalog,
      getActiveTools: () => active,
      setActiveTools: vi.fn((next: string[]) => {
        active = [...next];
      }),
      on(event: string, fn: (...args: unknown[]) => unknown) {
        const list = handlers.get(event) ?? [];
        list.push(fn);
        handlers.set(event, list);
      },
    } as unknown as ExtensionAPI;

    const router = createRouterController(pi);
    for (const fn of handlers.get("session_start") ?? []) await fn({});
    expect(router.state.activatedTools.has("git_diff")).toBe(true);
    expect(active).toContain("git_diff");

    // Readonly-prefixed turn must NOT strip explicitly activated tools
    router.state.activatedTools.set("dbgAttach", 1);
    for (const fn of handlers.get("before_agent_start") ?? []) {
      await fn({ prompt: "review the crash logs" });
    }
    expect(active).toContain("dbgAttach");
    expect(active).toContain("git_diff");
  });

  it("recognizes all real memory and history recall tools in isMemoryRecallToolName", () => {
    for (const toolName of [
      "memory_recall",
      "memoryResolveUri",
      "historySearch",
      "historyRead",
      "sessionSearch",
    ]) {
      expect(isMemoryRecallToolName(toolName)).toBe(true);
    }
    expect(isMemoryRecallToolName("memory_save")).toBe(false);
    expect(isMemoryRecallToolName("read")).toBe(false);
    expect(isMemoryRecallToolName("artWrite")).toBe(false);
  });
});
