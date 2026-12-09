// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";

vi.mock("@app/ui-contract/pi-client", () => ({
  marketplaceList: vi.fn(async () => ({
    sources: [
      {
        sourceName: "Official MCP Registry",
        sourceKind: "remote",
        sourceKindValue: "remote",
        sourceUrlOrPath: "https://registry.modelcontextprotocol.io/v0.1/servers",
        builtIn: true,
        plugins: [
          {
            name: "io.github.upstash/context7",
            version: "1.0.0",
            description: "Docs lookup",
            relativePath: "io.github.upstash/context7",
            skillCount: 0,
            hasHooks: false,
            hasAgents: false,
            hasMcp: true,
            installStatus: "available",
          },
        ],
      },
    ],
  })),
  marketplaceAction: vi.fn(async () => ({ ok: true })),
  pluginsList: vi.fn(async () => ({ plugins: [] })),
  pluginsAction: vi.fn(async () => ({ ok: true })),
  reloadPiExtensions: vi.fn(async () => []),
  mcpList: vi.fn(async () => []),
  mcpToggle: vi.fn(async () => undefined),
  mcpDelete: vi.fn(async () => undefined),
  mcpAuthTrigger: vi.fn(async () => ({ status: "authenticated" })),
}));

vi.mock("@app/ui-shared/use-agent-paths", () => ({
  useAgentPaths: () => ({ plugins: "C:\\Users\\Test\\.ninsor\\plugins" }),
}));

import { CustomizePage } from "../CustomizePage";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

describe("CustomizePage & MarketplacePanel", () => {
  it("opens official 3-dot DropdownMenu and switches Marketplace, Installed Plugins, and MCP Servers", async () => {
    render(<CustomizePage />);
    const menuBtn = screen.getByTestId("customize-sections-menu");
    fireEvent.click(menuBtn);
    expect(screen.getByRole("menuitemradio", { name: "Marketplace" })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: "Installed Plugins" })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: "MCP Servers" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitemradio", { name: "Installed Plugins" }));
    expect(await screen.findByText(/No plugins installed/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId("customize-sections-menu"));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "MCP Servers" }));
    expect(await screen.findByText(/No MCP servers configured/i)).toBeTruthy();
  });

  it("uses @app/ui-primitives Select (no raw <select>) and token-only CSS in CustomizePage", () => {
    const mpSrc = readFileSync(join(HERE, "MarketplacePanel.tsx"), "utf8");
    expect(mpSrc).not.toMatch(/<select[\s>]/);
    expect(mpSrc).toMatch(/from\s+"@app\/ui-primitives"/);

    const cssSrc = readFileSync(join(HERE, "CustomizePage.module.css"), "utf8");
    expect(cssSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(cssSrc).not.toContain("--wb-text-primary");

    const homeCss = readFileSync(
      join(HERE, "../../../../browser/styles/home.css"),
      "utf8",
    );
    expect(homeCss).toContain(".marketplace-panel input.marketplace-panel__search-input");
    expect(homeCss).toContain(".marketplace-panel__spinner");
  });

  it("shows spinning loader while marketplace sources are loading", async () => {
    cleanup();
    const { marketplaceList } = await import("@app/ui-contract/pi-client");
    vi.mocked(marketplaceList).mockImplementationOnce(() => new Promise<never>(() => {}));
    render(<CustomizePage />);
    expect(screen.getByTestId("marketplace-loading-spinner")).toBeTruthy();
    expect(screen.getByText("Loading official marketplace...")).toBeTruthy();
    cleanup();
  });
});
