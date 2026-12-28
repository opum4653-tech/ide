/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  deriveMcpRegistryFallbackUrl,
  deriveOfficialIconUrl,
  deriveOfficialMcpConfig,
  fetchOfficialGitMarketplaceCatalog,
  fetchOfficialMcpRegistryCatalog,
  normalizeGitPluginSourcePath,
} from "../../../node/resources/marketplaceOfficial";
import { installManagedPackage, removeManagedPackage } from "../../../node/resources/marketplaceManaged";
import {
  listMarketplaceMcpServers,
  listMarketplaceSkillRoots,
  listNinsorPluginCommandFiles,
  listPlugins,
  setPluginEnabled,
} from "../../../node/resources/marketplacePlugins";

const tempDirs: string[] = [];

function createTempDataEnv() {
  const dir = mkdtempSync(join(tmpdir(), "ninide-mkt-test-"));
  tempDirs.push(dir);
  const runtimeDir = join(dir, ".ninsor", "runtime");
  mkdirSync(runtimeDir, { recursive: true });
  process.env.APP_AGENT_DIR = runtimeDir;
  return { root: dir, pluginsRoot: join(dir, ".ninsor", "plugins"), runtimeDir };
}

afterEach(() => {
  delete process.env.APP_AGENT_DIR;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("marketplaceOfficial adapters", () => {
  it("derives remote HTTP and stdio MCP configs from Official MCP Registry records", () => {
    const remote = deriveOfficialMcpConfig({
      name: "io.github.upstash/context7",
      remotes: [{ type: "streamable-http", url: "https://mcp.context7.com/mcp" }],
    });
    expect(remote.serverKey).toBe("context7");
    expect(remote.config).toEqual({ url: "https://mcp.context7.com/mcp", transport: "streamable-http" });

    const stdio = deriveOfficialMcpConfig({
      name: "io.modelcontextprotocol/github",
      packages: [
        {
          registryType: "npm",
          identifier: "@modelcontextprotocol/server-github",
          environmentVariables: [{ name: "GITHUB_PERSONAL_ACCESS_TOKEN", isRequired: true }],
        },
      ],
    });
    expect(stdio.serverKey).toBe("github");
    expect(stdio.config).toEqual({
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-github"],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: "${GITHUB_PERSONAL_ACCESS_TOKEN}" },
    });
    expect(stdio.requiredEnv).toEqual(["GITHUB_PERSONAL_ACCESS_TOKEN"]);
  });

  it("parses paginated Official MCP Registry responses", async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          servers: [
            {
              server: {
                name: "io.github.upstash/context7",
                version: "1.0.0",
                description: "Up-to-date docs",
                remotes: [{ type: "streamable-http", url: "https://mcp.context7.com/mcp" }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const list = await fetchOfficialMcpRegistryCatalog(
      "https://registry.modelcontextprotocol.io/v0.1/servers",
      mockFetch as unknown as typeof fetch,
      1,
    );
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: "io.github.upstash/context7",
      version: "1.0.0",
      type: "mcp",
    });
  });

  it("parses .claude-plugin/marketplace.json and normalizes relative plugin sources", async () => {
    const mockFetch = async (url: string) => {
      if (url.includes(".claude-plugin/marketplace.json")) {
        return new Response(
          JSON.stringify({
            plugins: [
              {
                name: "code-review",
                description: "Automated PR review",
                source: "./plugins/code-review",
                category: "development",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    };

    const entries = await fetchOfficialGitMarketplaceCatalog(
      "https://github.com/anthropics/claude-plugins-official",
      mockFetch as unknown as typeof fetch,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      name: "code-review",
      tarball: "plugins/code-review",
      type: "plugin",
    });
    expect(normalizeGitPluginSourcePath("./plugins/demo", "demo")).toEqual({ relativePath: "plugins/demo" });
  });

  it("parses .agents/plugins/marketplace.json (OpenAI official) with local and git-subdir sources", async () => {
    const mockFetch = async (url: string) => {
      if (url.endsWith("/.agents/plugins/marketplace.json")) {
        return new Response(
          JSON.stringify({
            name: "openai-curated",
            plugins: [
              {
                name: "linear",
                source: { source: "local", path: "./plugins/linear" },
                category: "Productivity",
              },
              {
                name: "qodo",
                source: { source: "git-subdir", url: "https://github.com/qodo-ai/qodo-skills.git", path: "codex-packages/qodo" },
                category: "Developer Tools",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("not found", { status: 404 });
    };

    const entries = await fetchOfficialGitMarketplaceCatalog(
      "https://github.com/openai/plugins",
      mockFetch as unknown as typeof fetch,
    );
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.name === "linear")).toMatchObject({
      tarball: "plugins/linear",
      repoUrl: "https://github.com/openai/plugins",
      type: "plugin",
    });
    expect(entries.find((e) => e.name === "qodo")).toMatchObject({
      tarball: "codex-packages/qodo",
      repoUrl: "https://github.com/qodo-ai/qodo-skills.git",
      type: "plugin",
    });
  });

  it("derives authentic vendor icon URLs and MCP registry fallbacks", () => {
    expect(deriveMcpRegistryFallbackUrl("io.github.upstash/context7")).toBe("https://github.com/upstash");
    expect(deriveMcpRegistryFallbackUrl("ac.inference.sh/mcp")).toBe("https://inference.sh");
    expect(deriveMcpRegistryFallbackUrl("ac.snag/snag")).toBe("https://snag.ac");

    expect(
      deriveOfficialIconUrl("https://www.activecampaign.com", undefined, "https://github.com/ActiveCampaign/plugin.git"),
    ).toBe("https://github.com/ActiveCampaign.png?size=64");
    expect(deriveOfficialIconUrl("https://compare.ac/ai-assistants")).toBe(
      "https://www.google.com/s2/favicons?domain=compare.ac&sz=64",
    );
    expect(deriveOfficialIconUrl("https://example.com", "https://cdn.example.com/logo.png")).toBe(
      "https://cdn.example.com/logo.png",
    );
  });
});

describe("canonical pluginsDir (~/.ninsor/plugins) installation & runtime loading", () => {
  it("installs into pluginsDir, parses .claude-plugin + .mcp.json + skills + commands, and removes cleanly", async () => {
    const { root, pluginsRoot } = createTempDataEnv();
    const srcPlugin = join(root, "staging-src", "notion-plugin");
    mkdirSync(join(srcPlugin, ".claude-plugin"), { recursive: true });
    mkdirSync(join(srcPlugin, "skills", "notion-search"), { recursive: true });
    mkdirSync(join(srcPlugin, "commands"), { recursive: true });

    writeFileSync(
      join(srcPlugin, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: "notion-official", version: "2.1.0", description: "Notion MCP + skills" }),
    );
    writeFileSync(
      join(srcPlugin, ".mcp.json"),
      JSON.stringify({ mcpServers: { notion: { url: "https://mcp.notion.com/mcp", transport: "streamable-http" } } }),
    );
    writeFileSync(join(srcPlugin, "skills", "notion-search", "SKILL.md"), "---\ndescription: Search Notion\n---\n");
    writeFileSync(join(srcPlugin, "commands", "sync-docs.md"), "---\ndescription: Sync Notion docs\n---\n");

    const dest = join(pluginsRoot, "notion-official");
    await installManagedPackage(srcPlugin, dest, true);

    expect(existsSync(join(pluginsRoot, "notion-official", ".mcp.json"))).toBe(true);

    const installed = await listPlugins(root);
    expect(installed).toHaveLength(1);
    expect(installed[0]).toMatchObject({
      name: "notion-official",
      version: "2.1.0",
      skillCount: 1,
      commandCount: 1,
      mcpServerCount: 1,
      enabled: true,
    });

    const mcps = await listMarketplaceMcpServers(root);
    expect(mcps.map((m) => m.name)).toContain("notion");
    const skillRoots = await listMarketplaceSkillRoots(root);
    expect(skillRoots).toHaveLength(1);
    const cmds = await listNinsorPluginCommandFiles(root);
    expect(cmds).toHaveLength(1);

    await setPluginEnabled("notion-official", false);
    expect(await listMarketplaceMcpServers(root)).toHaveLength(0);

    await setPluginEnabled("notion-official", true);
    expect(await listMarketplaceMcpServers(root)).toHaveLength(1);

    await removeManagedPackage(dest);
    expect(existsSync(dest)).toBe(false);
    expect(await listPlugins(root)).toHaveLength(0);
  });
});
