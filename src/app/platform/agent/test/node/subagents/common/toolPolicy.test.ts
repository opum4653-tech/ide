/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  expandAgentToolSelection,
  filterToolsForSubagent,
  isAgentToolSelectionReadOnly,
} from "../../../../node/subagents/common/toolPolicy";

const TOOLS = [
  { name: "read" },
  { name: "grep" },
  { name: "edit" },
  { name: "write" },
  { name: "bash" },
  { name: "taskManage" },
  { name: "web_search" },
  { name: "multiAgent" },
  { name: "batchTask" },
  { name: "subRun" },
  { name: "swarmRun" },
  { name: "teamSpawn" },
  { name: "subWait" },
];

describe("subagent tool policy", () => {
  it("expands VS Code custom agent tool aliases", () => {
    const expanded = expandAgentToolSelection(["read", "search"]);
    expect(expanded.has("read")).toBe(true);
    expect(expanded.has("grep")).toBe(true);
    expect(expanded.has("codebaseSearch")).toBe(true);
    expect(expanded.has("edit")).toBe(false);
  });

  it("enforces the tools allowlist and removes nested spawn tools", () => {
    const filtered = filterToolsForSubagent(TOOLS, { tools: ["read", "search"] });
    expect(filtered.map((tool) => tool.name)).toEqual(["read", "grep"]);
  });

  it("never gives a child session nested spawn tools by default", () => {
    const filtered = filterToolsForSubagent(TOOLS, {});
    const names = filtered.map((tool) => tool.name);
    for (const blocked of ["multiAgent", "batchTask", "subRun", "swarmRun", "teamSpawn"]) {
      expect(names).not.toContain(blocked);
    }
    expect(names).toContain("subWait");
  });

  it("removes file-mutating tools for read-only agents", () => {
    const filtered = filterToolsForSubagent(TOOLS, { readOnly: true });
    const names = filtered.map((tool) => tool.name);
    expect(names).not.toContain("edit");
    expect(names).not.toContain("write");
    expect(names).not.toContain("taskManage");
    expect(names).toContain("read");
    expect(names).toContain("grep");
    expect(names).toContain("bash");
  });

  it("treats the VS Code '*' tool selection as all tools", () => {
    const filtered = filterToolsForSubagent(TOOLS, { tools: ["*"] });
    const names = filtered.map((tool) => tool.name);
    expect(names).toContain("read");
    expect(names).toContain("edit");
    expect(names).not.toContain("multiAgent");
    expect(isAgentToolSelectionReadOnly(["*"])).toBe(false);
  });

  it("derives read-only only when every selected tool is read-only", () => {
    expect(isAgentToolSelectionReadOnly(["read", "search"])).toBe(true);
    expect(isAgentToolSelectionReadOnly(["read", "edit"])).toBe(false);
    expect(isAgentToolSelectionReadOnly(["read", "execute"])).toBe(false);
    expect(isAgentToolSelectionReadOnly(undefined)).toBe(false);
    expect(isAgentToolSelectionReadOnly([])).toBe(false);
  });
});
