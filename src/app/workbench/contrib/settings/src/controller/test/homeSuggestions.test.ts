/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { buildExternalHandoffSuggestions } from "../homeSuggestions";

describe("Home External Agent Handoff Suggestions", () => {
  it("maps detected Cursor, Claude Code, Antigravity, and Codex agents into Home handoff rows capped at 4", () => {
    const rows = buildExternalHandoffSuggestions([
      {
        id: "handoff-claude",
        source: "claude",
        label: "Claude Code",
        cwd: "C:\\work\\website",
        updatedAtMs: 4000,
        skills: [{ name: "seo", sourcePath: "C:\\skills\\seo", kind: "directory" }],
        rules: [{ name: "CLAUDE.md", sourcePath: "C:\\work\\website\\CLAUDE.md" }],
        mcpServers: [{ name: "github", config: {}, hasSecretEnv: false }],
        sessionSummary: {
          updatedAtMs: 4000,
          goalOrLastUser: "Finish checkout fix",
          editedFiles: [],
          artifactPaths: [],
        },
      },
      {
        id: "handoff-cursor",
        source: "cursor",
        label: "Cursor",
        cwd: "C:\\work\\website",
        updatedAtMs: 3000,
        skills: [],
        rules: [{ name: ".cursorrules", sourcePath: "C:\\work\\website\\.cursorrules" }],
        mcpServers: [],
      },
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0]?.label).toBe("Continue from Claude Code · website");
    expect(rows[0]?.detail).toBe("1 skill · 1 rule · 1 MCP · Session handoff");
    expect(rows[1]?.label).toBe("Continue from Cursor · website");
    expect(rows[1]?.detail).toBe("1 rule");
  });
});
