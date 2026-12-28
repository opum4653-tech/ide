/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ToolInfo } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";
import { createRouterController, scoreToolRelevance } from "../../../../node/tools/router/toolSearch";
import { DOMAIN_PACKS } from "../../../../node/tools/router/catalog";

function buildFakePi(catalog: ToolInfo[]) {
  const handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();
  const tools = new Map<string, { execute: (...args: unknown[]) => Promise<unknown> }>();
  let activeTools: string[] = [];

  const pi = {
    registerTool(def: { name: string; execute: (...args: unknown[]) => Promise<unknown> }) {
      tools.set(def.name, def);
    },
    getAllTools: () => catalog,
    setActiveTools: vi.fn((next: string[]) => {
      activeTools = [...next];
    }),
    on(event: string, fn: (...args: unknown[]) => unknown) {
      const list = handlers.get(event) ?? [];
      list.push(fn);
      handlers.set(event, list);
    },
  } as unknown as ExtensionAPI;

  return {
    pi,
    getTool: (name: string) => tools.get(name)!,
    getActiveTools: () => activeTools,
    emit: async (event: string, payload: unknown) => {
      for (const fn of handlers.get(event) ?? []) {
        await fn(payload);
      }
    },
  };
}

function makeTool(name: string, description: string): ToolInfo {
  return { name, description, parameters: {} } as unknown as ToolInfo;
}

describe("toolSearch adaptive discovery", () => {
  const largeCatalog: ToolInfo[] = [
    makeTool("read", "Read file"),
    makeTool("grep", "Search files"),
    makeTool("toolSearch", "Search tools"),
    ...DOMAIN_PACKS.fs.map((name) => makeTool(name, `Filesystem tool ${name}`)),
    ...DOMAIN_PACKS.ast.map((name) => makeTool(name, `AST code analysis ${name}`)),
    ...Array.from({ length: 40 }, (_, i) => makeTool(`customTool${i + 1}`, `Specialized utility ${i + 1}`)),
  ];

  it("ranks exact and relevant tools higher and avoids unrelated tools", () => {
    expect(scoreToolRelevance(makeTool("fsHash", "Compute file hash"), "fsHash")).toBeGreaterThan(
      scoreToolRelevance(makeTool("dbQuery", "Run SQL query"), "fsHash"),
    );
    expect(scoreToolRelevance(makeTool("dbQuery", "Run SQL query"), "fsHash")).toBe(0);
  });

  it("does not bloat context on empty query+pack, and activates full pack without 25-tool cap or duplicates", async () => {
    const fake = buildFakePi(largeCatalog);
    const router = createRouterController(fake.pi);
    const toolSearch = fake.getTool("toolSearch");

    const emptyRes = (await toolSearch.execute("1", {})) as { details: { activated: string[] } };
    expect(emptyRes.details.activated).toEqual([]);

    const fsRes = (await toolSearch.execute("2", { pack: "fs" })) as { details: { activated: string[] } };
    expect(fsRes.details.activated.length).toBe(DOMAIN_PACKS.fs.length);
    const activeAfterFs = fake.getActiveTools();
    expect(new Set(activeAfterFs).size).toBe(activeAfterFs.length);
    expect(activeAfterFs).not.toContain("customTool1");

    // KV-cache stability: before_agent_start must NOT thrash/evict active tools mid-session.
    for (let i = 0; i < 10; i++) {
      await fake.emit("before_agent_start", {});
    }
    expect(router.state.activatedTools.size).toBe(DOMAIN_PACKS.fs.length);
    expect(fake.getActiveTools()).toEqual(activeAfterFs);

    // Pruning happens cleanly on session_compact boundaries once unused beyond the stale turn window (16).
    for (let i = 0; i < 7; i++) {
      await fake.emit("before_agent_start", {});
    }
    await fake.emit("session_compact", {});
    expect(router.state.activatedTools.size).toBe(0);
  });

  it("discovers MCP tools regardless of mcp prefix or server__tool convention", async () => {
    const mcpCatalog: ToolInfo[] = [
      makeTool("read", "Read file"),
      makeTool("toolSearch", "Search tools"),
      makeTool("mcpReadResource", "Read MCP resource"),
      makeTool("github__create_issue", "Create GitHub issue via MCP server"),
    ];
    const fake = buildFakePi(mcpCatalog);
    createRouterController(fake.pi);
    const toolSearch = fake.getTool("toolSearch");
    const res = (await toolSearch.execute("m1", { pack: "mcp" })) as { details: { activated: string[] } };
    expect(res.details.activated).toContain("mcpReadResource");
    expect(res.details.activated).toContain("github__create_issue");
  });
});
