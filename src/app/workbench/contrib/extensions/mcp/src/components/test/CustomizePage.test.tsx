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

vi.mock("@app/contract/ninsorAgentClient", () => ({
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
  reloadNinsorExtensions: vi.fn(async () => []),
  mcpList: vi.fn(async () => []),
  mcpToggle: vi.fn(async () => undefined),
  mcpDelete: vi.fn(async () => undefined),
  mcpAuthTrigger: vi.fn(async () => ({ status: "authenticated" })),
  skillsList: vi.fn(async () => []),
  skillsAdd: vi.fn(async () => undefined),
  skillsRemove: vi.fn(async () => undefined),
  skillsToggle: vi.fn(async () => undefined),
}));

vi.mock("@app/shared/useAgentPaths", () => ({
  useAgentPaths: () => ({ plugins: "C:\\Users\\Test\\.ninsor\\plugins" }),
}));

import { APP_BRAND_NAME } from "@app/platform/appVersion";
import { CustomizePage } from "../CustomizePage";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

describe("CustomizePage & MarketplacePanel", () => {
  it("renders dynamic brand hero, top pill tabs, and preserved 3-dot DropdownMenu", async () => {
    render(<CustomizePage />);
    expect(screen.getByText(`Customize ${APP_BRAND_NAME}`)).toBeTruthy();
    expect(
      screen.getByText(`Add apps, skills, and plugins so ${APP_BRAND_NAME} can work smarter for you`),
    ).toBeTruthy();
    expect(screen.queryByText(/· Marketplace/i)).toBeNull();
    expect(screen.getByPlaceholderText("Search")).toBeTruthy();

    expect(screen.getByTestId("customize-tab-discover")).toBeTruthy();
    expect(screen.getByTestId("customize-tab-connectors")).toBeTruthy();
    expect(screen.getByTestId("customize-tab-skills")).toBeTruthy();
    expect(await screen.findByTestId("discover-section-popular")).toBeTruthy();

    fireEvent.click(screen.getByTestId("customize-tab-connectors"));
    expect(await screen.findByText(/No MCP servers configured/i)).toBeTruthy();

    fireEvent.click(screen.getByTestId("customize-tab-skills"));
    expect(await screen.findByText(/No skills installed yet/i)).toBeTruthy();

    const menuBtn = screen.getByTestId("customize-sections-menu");
    fireEvent.click(menuBtn);
    expect(screen.getByRole("menuitemradio", { name: "Discover" })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: "Connectors" })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: "Skills" })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: "Installed Plugins" })).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitemradio", { name: "Installed Plugins" }));
    expect(await screen.findByText(/No plugins installed/i)).toBeTruthy();
  });

  it("uses @app/primitives Select (no raw <select>), APP_BRAND_NAME, and token-only CSS", () => {
    const mpSrc = readFileSync(join(HERE, "MarketplacePanel.tsx"), "utf8");
    expect(mpSrc).not.toMatch(/<select[\s>]/);
    expect(mpSrc).toMatch(/from\s+"@app\/primitives"/);

    const cpSrc = readFileSync(join(HERE, "CustomizePage.tsx"), "utf8");
    expect(cpSrc).toContain("APP_BRAND_NAME");
    expect(cpSrc).not.toMatch(/\bGemini\b/);

    const cssSrc = readFileSync(join(HERE, "CustomizePage.module.css"), "utf8");
    expect(cssSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(cssSrc).not.toContain("--wb-text-primary");

    const homeCss = readFileSync(
      join(process.cwd(), "src/app/workbench/browser/styles/home.css"),
      "utf8",
    );
    expect(homeCss).toContain(".marketplace-panel input.marketplace-panel__search-input");
    expect(homeCss).toContain(".marketplace-panel__spinner");
  });

  it("shows skeleton grid while marketplace sources are loading", async () => {
    cleanup();
    const { marketplaceList } = await import("@app/contract/ninsorAgentClient");
    vi.mocked(marketplaceList).mockImplementationOnce(() => new Promise<never>(() => {}));
    render(<CustomizePage />);
    expect(screen.getByTestId("marketplace-loading-spinner")).toBeTruthy();
    expect(screen.getAllByLabelText("Loading official marketplace").length).toBeGreaterThan(0);
    cleanup();
  });
});
