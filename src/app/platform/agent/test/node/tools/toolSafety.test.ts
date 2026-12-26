/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, expect } from "vitest";

import { createTaskAwareTool, toolExecutionMode } from "../../../../../code/electronMain/host/core/taskAwareTool";
import { registerGuardedTool } from "../../../node/tools/common/toolSafety";

import type { HarnessToolDefinition } from "../../../../../code/electronMain/host/core/taskAwareTool";

describe("parallel tool execution defaults", () => {
  it("marks readonly and network guarded tools as parallel executionMode", () => {
    const registered: Array<{ name: string; executionMode?: string }> = [];
    const fakePi = {
      registerTool(def: { name: string; executionMode?: string }) {
        registered.push(def);
      },
    };

    registerGuardedTool(fakePi as never, {
      name: "testRead",
      label: "Read",
      description: "Read",
      access: "readonly",
      parameters: { type: "object", properties: {} },
      execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
    });
    registerGuardedTool(fakePi as never, {
      name: "testNet",
      label: "Net",
      description: "Net",
      access: "network",
      parameters: { type: "object", properties: {} },
      execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
    });
    registerGuardedTool(fakePi as never, {
      name: "testExec",
      label: "Exec",
      description: "Exec",
      access: "exec",
      parameters: { type: "object", properties: {} },
      execute: async () => ({ content: [{ type: "text", text: "ok" }] }),
    });

    expect(registered.find((t) => t.name === "testRead")?.executionMode).toBe("parallel");
    expect(registered.find((t) => t.name === "testNet")?.executionMode).toBe("parallel");
    expect(registered.find((t) => t.name === "testExec")?.executionMode).toBe("sequential");
  });

  it("enables parallel executionMode for built-in readonly/search and per-file locked edit tools in taskAwareTool", () => {
    expect(toolExecutionMode({ name: "read" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "grep" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "web_search" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "searchSubagent" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "edit" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "write" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "multiEdit" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "git_status" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "git_diff" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "workspace_repomap" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "workspace_diagnostics" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "astTypecheck" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "testFailure" } as never)).toBe("parallel");
    expect(toolExecutionMode({ name: "bash" } as never)).toBe("sequential");
    expect(toolExecutionMode({ name: "powershell" } as never)).toBe("sequential");
    expect(toolExecutionMode({ name: "testRun" } as never)).toBe("sequential");
    expect(toolExecutionMode({ name: "gitCommit" } as never)).toBe("sequential");
  });
});

describe("taskAwareTool cancellation & timeout", () => {
  const noopLookup = () => undefined;
  const fakeCtx = {} as never;

  function makeTool(overrides: Partial<HarnessToolDefinition> = {}): HarnessToolDefinition {
    return {
      name: "read",
      label: "Read",
      description: "Read a file",
      parameters: { type: "object", properties: {} },
      execute: (async () => ({ content: [{ type: "text", text: "ok" }] })) as never,
      ...overrides,
    } as HarnessToolDefinition;
  }

  it("returns ABORTED_BEFORE_DISPATCH when caller signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const wrapped = createTaskAwareTool(makeTool(), noopLookup);
    const result = (await wrapped.execute("call-1", {}, controller.signal, undefined, fakeCtx)) as {
      isError?: boolean;
      details?: { code?: string };
    };
    expect(result.isError).toBe(true);
    expect(result.details?.code).toBe("ABORTED_BEFORE_DISPATCH");
  });

  it("returns TOOL_TIMEOUT when execution exceeds timeoutMs", async () => {
    const wrapped = createTaskAwareTool(
      makeTool({
        timeoutMs: 20,
        execute: (async () => {
          await new Promise((r) => setTimeout(r, 100));
          return { content: [{ type: "text", text: "ok" }] };
        }) as never,
      }),
      noopLookup,
    );
    const result = (await wrapped.execute("call-2", {}, undefined, undefined, fakeCtx)) as {
      isError?: boolean;
      details?: { code?: string };
    };
    expect(result.isError).toBe(true);
    expect(result.details?.code).toBe("TOOL_TIMEOUT");
  });

  it("returns ABORTED when task signal aborts during execution", async () => {
    const taskController = new AbortController();
    const wrapped = createTaskAwareTool(
      makeTool({
        execute: (async () => {
          await new Promise((r) => setTimeout(r, 100));
          return { content: [{ type: "text", text: "ok" }] };
        }) as never,
      }),
      () => taskController.signal,
    );
    const pending = wrapped.execute("call-3", {}, undefined, undefined, fakeCtx);
    taskController.abort();
    const result = (await pending) as { isError?: boolean; details?: { code?: string } };
    expect(result.isError).toBe(true);
    expect(result.details?.code).toBe("ABORTED");
  });
});
