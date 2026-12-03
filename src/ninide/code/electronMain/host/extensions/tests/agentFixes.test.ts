/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import ninIDEWebTools, { parseDuckDuckGoHtmlResults } from "../webTools";
import { coreToolsForMode } from "../router/catalog";
import { runSearchSubagentQuery } from "../subagents/searchSubagent";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Agent audit fixes", () => {
  it("parses real organic HTML search results and sets web tools to parallel", () => {
    const html = `
      <div class="result">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Freact.dev%2Freference">React Reference Docs</a>
        <a class="result__snippet">Official API docs for React hooks &amp; components.</a>
      </div>
    `;
    const parsed = parseDuckDuckGoHtmlResults(html, 5);
    expect(parsed).toEqual([
      {
        title: "React Reference Docs",
        snippet: "Official API docs for React hooks & components.",
        url: "https://react.dev/reference",
      },
    ]);

    const tools = new Map<string, { executionMode?: string }>();
    const fakePi = {
      registerTool(def: { name: string; executionMode?: string }) {
        tools.set(def.name, def);
      },
    } as unknown as ExtensionAPI;
    ninIDEWebTools()(fakePi);
    expect(tools.get("web_search")?.executionMode).toBe("parallel");
    expect(tools.get("web_fetch")?.executionMode).toBe("parallel");
  });

  it("includes web search, fetch, and inAppBrowser in agent core tools", () => {
    const agentTools = coreToolsForMode("agent");
    expect(agentTools).toContain("web_search");
    expect(agentTools).toContain("web_fetch");
    expect(agentTools).toContain("inAppBrowser");
    expect(agentTools).toContain("fsStat");
  });

  it("scans multiple subdirectories concurrently in searchSubagent", async () => {
    const root = mkdtempSync(join(tmpdir(), "ninide-subsearch-"));
    tempDirs.push(root);
    mkdirSync(join(root, "modA"), { recursive: true });
    mkdirSync(join(root, "modB"), { recursive: true });
    writeFileSync(join(root, "modA", "alpha.ts"), "export const uniqueSignalToken = 1;\n", "utf8");
    writeFileSync(join(root, "modB", "beta.ts"), "export const uniqueSignalToken = 2;\n", "utf8");

    const res = await runSearchSubagentQuery(root, "uniqueSignalToken", undefined, 10, ["modA", "modB"]);
    expect(res.matches.length).toBe(2);
    expect(res.files).toContain("modA/alpha.ts");
    expect(res.files).toContain("modB/beta.ts");
  });
});
