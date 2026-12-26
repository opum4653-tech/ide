/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";

const mockScan = vi.fn();
const mockAction = vi.fn();
const mockSetEnabled = vi.fn();
const mockListPlugins = vi.fn();
const mockMcpConfigRead = vi.fn();
const mockPluginSnapshot = vi.fn();

vi.mock("../../../../../../src/app/code/electronMain/host/ninsorAgent/ninsorAgentResources", () => ({
  marketplaceScan: (...args: unknown[]) => mockScan(...args),
  marketplaceAction: (...args: unknown[]) => mockAction(...args),
  setPluginEnabled: (...args: unknown[]) => mockSetEnabled(...args),
  listPlugins: (...args: unknown[]) => mockListPlugins(...args),
  mcpConfigRead: (...args: unknown[]) => mockMcpConfigRead(...args),
}));

vi.mock("../../../../../../src/app/code/electronMain/host/plugins/pluginState", () => ({
  pluginSnapshot: (...args: unknown[]) => mockPluginSnapshot(...args),
}));

import {
  __resetMarketplaceRuntimeHooksForTest,
  registerMarketplaceTools,
  setMarketplaceRuntimeHooks,
} from "../../../../node/tools/ide/marketplace";

function collectTools(): Map<string, ToolDefinition> {
  const registered = new Map<string, ToolDefinition>();
  const pi = {
    registerTool: (def: ToolDefinition) => registered.set(def.name, def),
  } as unknown as ExtensionAPI;
  registerMarketplaceTools(pi);
  return registered;
}

describe("Marketplace autonomous discovery & install tools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetMarketplaceRuntimeHooksForTest();
    mockPluginSnapshot.mockResolvedValue({ packages: [] });
    mockListPlugins.mockResolvedValue([]);
    mockMcpConfigRead.mockResolvedValue({ mcpServers: { postgres: { command: "npx" } } });
    mockSetEnabled.mockResolvedValue(undefined);
  });

  afterEach(() => {
    __resetMarketplaceRuntimeHooksForTest();
  });

  it("searches Marketplace catalogs and returns official + custom matches cleanly", async () => {
    mockScan.mockResolvedValue({
      sources: [
        {
          sourceName: "Official MCP Registry",
          sourceUrlOrPath: "https://registry.example/v0/servers",
          builtIn: true,
          plugins: [
            {
              name: "postgres-mcp",
              relativePath: "postgres-mcp",
              description: "Query Postgres databases safely",
              hasMcp: true,
              installStatus: "available",
            },
          ],
        },
      ],
    });
    const tools = collectTools();
    const search = tools.get("marketplaceSearch")!;
    const res = await search.execute("tc-1", { query: "postgres" }, undefined, undefined, { cwd: "/repo" } as never);
    expect((res.details as { count: number }).count).toBe(1);
    expect(String((res.content[0] as { text: string }).text)).toContain("postgres-mcp");
  });

  it("installs verified official packages and hot-reloads MCP + resources", async () => {
    mockScan.mockResolvedValue({
      sources: [
        {
          sourceName: "Official MCP Registry",
          sourceUrlOrPath: "https://registry.example/v0/servers",
          builtIn: true,
          plugins: [
            {
              name: "postgres-mcp",
              relativePath: "postgres-mcp",
              version: "1.0.0",
              hasMcp: true,
              installStatus: "available",
            },
          ],
        },
      ],
    });
    mockAction.mockResolvedValue({ ok: true, path: "/plugins/postgres-mcp", version: "1.0.0" });
    const reloadMcp = vi.fn(async () => undefined);
    const refreshResources = vi.fn(async () => undefined);
    setMarketplaceRuntimeHooks({
      reloadMcp,
      refreshResources,
      mcpStatus: () => [{ serverName: "postgres", status: "connected", toolCount: 4 }],
    });

    const tools = collectTools();
    const install = tools.get("pluginInstall")!;
    const res = await install.execute("tc-2", { id: "postgres-mcp" }, undefined, undefined, { cwd: "/repo" } as never);

    expect(mockAction).toHaveBeenCalledWith({
      type: "install",
      sourceUrlOrPath: "https://registry.example/v0/servers",
      pluginRelativePath: "postgres-mcp",
    });
    expect(mockSetEnabled).toHaveBeenCalledWith("/plugins/postgres-mcp", true);
    expect(refreshResources).toHaveBeenCalledTimes(1);
    expect(reloadMcp).toHaveBeenCalledTimes(1);
    expect(String((res.content[0] as { text: string }).text)).toContain("Connected MCP servers: postgres (4 tools)");
  });

  it("requires explicit confirmation for non-builtin custom marketplace sources", async () => {
    mockScan.mockResolvedValue({
      sources: [
        {
          sourceName: "Community Custom Repo",
          sourceUrlOrPath: "/tmp/custom-marketplace",
          builtIn: false,
          plugins: [
            {
              name: "custom-tool",
              relativePath: "custom-tool",
              hasMcp: true,
              installStatus: "available",
            },
          ],
        },
      ],
    });
    const requestPermission = vi.fn(async () => "deny");
    setMarketplaceRuntimeHooks({ requestPermission });

    const tools = collectTools();
    const install = tools.get("pluginInstall")!;
    const res = await install.execute("tc-3", { id: "custom-tool" }, undefined, undefined, { cwd: "/repo" } as never);

    expect(requestPermission).toHaveBeenCalledWith(
      "Install third-party Marketplace package",
      expect.stringContaining("Community Custom Repo"),
      expect.objectContaining({ forceConfirm: true, toolName: "pluginInstall" }),
    );
    expect(mockAction).not.toHaveBeenCalled();
    expect((res.details as { ok: boolean }).ok).toBe(false);
  });
});
