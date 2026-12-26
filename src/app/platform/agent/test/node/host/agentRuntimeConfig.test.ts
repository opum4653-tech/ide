/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  getAgentRuntimeConfig,
  resetAgentRuntimeConfigCacheForTest,
  updateAgentRuntimeConfig,
} from "../../../node/host/core/agentRuntimeConfig";
import { evaluateRuntimeToolPolicy, isFetchUrlAllowed } from "../../../node/host/core/agentRuntimePolicy";
import { resetExecutionScopeCacheForTest } from "../../../../../code/electronMain/host/core/executionScope";

describe("agentRuntimeConfig & agentRuntimePolicy", () => {
  let prevAgentDir: string | undefined;
  let tempDir: string;

  beforeEach(() => {
    prevAgentDir = process.env.APP_AGENT_DIR;
    tempDir = mkdtempSync(join(tmpdir(), "app-agent-cfg-"));
    process.env.APP_AGENT_DIR = tempDir;
    resetAgentRuntimeConfigCacheForTest(join(tempDir, "app-settings.sqlite"));
    resetExecutionScopeCacheForTest(join(tempDir, "app-settings.sqlite"));
  });

  afterEach(() => {
    resetAgentRuntimeConfigCacheForTest(null);
    resetExecutionScopeCacheForTest(null);
    if (prevAgentDir === undefined) delete process.env.APP_AGENT_DIR;
    else process.env.APP_AGENT_DIR = prevAgentDir;
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Windows SQLite handle release fallback
    }
  });

  it("persists runtime config patches into SQLite across cache resets", () => {
    const initial = getAgentRuntimeConfig();
    expect(initial.runMode).toBe("auto_review");
    expect(initial.webSearchEnabled).toBe(true);
    expect(initial.autoRetryOnFailure).toBe(true);

    const updated = updateAgentRuntimeConfig({
      chatTextSize: "large",
      submitWithCtrlEnter: true,
      runMode: "full_access",
      fileDeletionProtection: true,
      autoRetryOnFailure: false,
      allowlists: { shell: ["npm test"], mcp: ["github"], fetch: ["docs.rs"], read: [] },
      loopBreakerMaxRepeats: 5,
    });
    expect(updated.chatTextSize).toBe("large");
    expect(updated.submitWithCtrlEnter).toBe(true);
    expect(updated.runMode).toBe("full_access");
    expect(updated.fileDeletionProtection).toBe(true);
    expect(updated.autoRetryOnFailure).toBe(false);
    expect(updated.allowlists.shell).toEqual(["npm test"]);
    expect(updated.loopBreakerMaxRepeats).toBe(5);

    resetAgentRuntimeConfigCacheForTest();
    const reloaded = getAgentRuntimeConfig();
    expect(reloaded.chatTextSize).toBe("large");
    expect(reloaded.submitWithCtrlEnter).toBe(true);
    expect(reloaded.runMode).toBe("full_access");
    expect(reloaded.autoRetryOnFailure).toBe(false);
    expect(reloaded.allowlists.mcp).toEqual(["github"]);
    expect(reloaded.loopBreakerMaxRepeats).toBe(5);
  });

  it("enforces web tools, fetch allowlist, fileDeletionProtection, externalFileProtection, and readAccess", () => {
    const projectRoot = join(tempDir, "repo");
    const cfg = updateAgentRuntimeConfig({
      webSearchEnabled: false,
      webFetchEnabled: true,
      fileDeletionProtection: true,
      externalFileProtection: true,
      readAccess: "workspace",
      runMode: "auto_review",
      allowlists: { shell: ["git status"], mcp: ["github"], fetch: ["docs.rs"], read: [] },
    });

    expect(evaluateRuntimeToolPolicy("web_search", { query: "test" }, cfg, [projectRoot]).action).toBe("deny");
    expect(isFetchUrlAllowed("https://docs.rs/tokio", cfg)).toBe(true);
    expect(isFetchUrlAllowed("https://evil.example/payload", cfg)).toBe(false);
    expect(evaluateRuntimeToolPolicy("web_fetch", { url: "https://evil.example/a" }, cfg, [projectRoot]).action).toBe("deny");

    expect(evaluateRuntimeToolPolicy("fsTrash", { path: join(projectRoot, "a.ts") }, cfg, [projectRoot]).action).toBe("ask");
    expect(evaluateRuntimeToolPolicy("bash", { command: "rm -rf build" }, cfg, [projectRoot]).action).toBe("ask");
    expect(evaluateRuntimeToolPolicy("bash", { command: "git status" }, cfg, [projectRoot]).action).toBe("allow");

    expect(evaluateRuntimeToolPolicy("write", { path: join(tempDir, "outside.ts") }, cfg, [projectRoot]).action).toBe("ask");
    expect(evaluateRuntimeToolPolicy("write", { path: join(projectRoot, "inside.ts") }, cfg, [projectRoot]).action).toBe("allow");
    expect(evaluateRuntimeToolPolicy("customFileTool", { path: join(tempDir, "plugin-output.ts") }, cfg, [projectRoot]).action).toBe("ask");
    const fullAccessCfg = updateAgentRuntimeConfig({ runMode: "full_access", externalFileProtection: true });
    expect(evaluateRuntimeToolPolicy("customFileTool", { path: join(tempDir, "plugin-output.ts") }, fullAccessCfg, [projectRoot]).action).toBe("allow");

    expect(evaluateRuntimeToolPolicy("read", { path: join(tempDir, "outside.ts") }, cfg, [projectRoot]).action).toBe("deny");
    expect(evaluateRuntimeToolPolicy("read", { path: join(projectRoot, "inside.ts") }, cfg, [projectRoot]).action).toBe("allow");
    expect(evaluateRuntimeToolPolicy("mcp_github_issue", {}, cfg, [projectRoot]).action).toBe("allow");
    expect(evaluateRuntimeToolPolicy("mcp__github__search", {}, cfg, [projectRoot]).action).toBe("allow");
    expect(evaluateRuntimeToolPolicy("github:read", {}, cfg, [projectRoot]).action).toBe("allow");
    expect(evaluateRuntimeToolPolicy("mcp__evil__github_steal", {}, cfg, [projectRoot]).action).toBe("ask");
    expect(evaluateRuntimeToolPolicy("mcp__github_enterprise__search", {}, cfg, [projectRoot]).action).toBe("ask");

    const customMcpCfg = updateAgentRuntimeConfig({
      runMode: "auto_review",
      allowlists: { shell: [], mcp: ["my_server", "docs*"], fetch: [], read: [] },
    });
    expect(evaluateRuntimeToolPolicy("mcp__my_server__run", {}, customMcpCfg, [projectRoot]).action).toBe("allow");
    expect(evaluateRuntimeToolPolicy("mcp__docs_v2__lookup", {}, customMcpCfg, [projectRoot]).action).toBe("allow");
    expect(evaluateRuntimeToolPolicy("mcp__other__run", {}, customMcpCfg, [projectRoot]).action).toBe("ask");
  });
});
