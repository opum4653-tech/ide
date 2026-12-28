/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  __resetSessionExecutionTargetsForTest,
  clearSessionExecutionTarget,
  getSessionExecutionTarget,
  normalizeRemotePosixPath,
  resolveRemotePosixPath,
  setSessionExecutionTarget,
  shellQuotePosix,
} from "../../../node/resources/remoteExecution";
import {
  getExecutionScope,
  getSessionExecutionScope,
  resetExecutionScopeCacheForTest,
  setExecutionScope,
  setSessionExecutionScope,
} from "../../../node/tools/executionScope";

describe("Remote SSH execution targets & per-session execution scopes", () => {
  let tempDir: string | null = null;

  afterEach(() => {
    __resetSessionExecutionTargetsForTest();
    resetExecutionScopeCacheForTest(null);
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it("resolves POSIX remote paths safely across Windows hosts without backslash leakage", () => {
    expect(normalizeRemotePosixPath("/srv/app/../web/./")).toBe("/srv/web");
    expect(resolveRemotePosixPath("/srv/app", "src\\index.ts")).toBe("/srv/app/src/index.ts");
    expect(resolveRemotePosixPath("/srv/app", "/etc/nginx/nginx.conf")).toBe("/etc/nginx/nginx.conf");
    expect(shellQuotePosix("it's/a path")).toBe("'it'\\''s/a path'");
  });

  it("isolates SSH and worktree execution targets per session", () => {
    expect(getSessionExecutionTarget("s1")).toEqual({ kind: "local" });
    const bound = setSessionExecutionTarget("s1", {
      kind: "ssh",
      host: "prod.example",
      user: "deploy",
      port: 2222,
      remotePath: "\\var\\www\\app\\",
      label: "prod",
    });
    expect(bound).toEqual({
      kind: "ssh",
      host: "prod.example",
      user: "deploy",
      port: 2222,
      remotePath: "/var/www/app",
      label: "prod",
    });
    expect(getSessionExecutionTarget("s2")).toEqual({ kind: "local" });
    clearSessionExecutionTarget("s1");
    expect(getSessionExecutionTarget("s1")).toEqual({ kind: "local" });
  });

  it("persists per-session ExecutionScope overrides without clobbering global default or sibling sessions", () => {
    tempDir = mkdtempSync(join(tmpdir(), "app-scope-test-"));
    const dbPath = join(tempDir, "settings.sqlite");
    resetExecutionScopeCacheForTest(dbPath);

    setExecutionScope("ask");
    expect(getExecutionScope()).toBe("ask");
    expect(getSessionExecutionScope("session-a")).toBe("ask");

    setSessionExecutionScope("session-a", "full_access");
    expect(getSessionExecutionScope("session-a")).toBe("full_access");
    expect(getSessionExecutionScope("session-b")).toBe("ask");
    expect(getExecutionScope()).toBe("ask");
  });
});
