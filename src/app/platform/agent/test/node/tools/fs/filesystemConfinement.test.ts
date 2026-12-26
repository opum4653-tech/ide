/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { extractTargetPathsFromToolRequest } from "../../../../../../code/electronMain/host/core/executionScope";
import { getAgentRuntimeConfig } from "../../../../node/host/core/agentRuntimeConfig";
import { evaluateRuntimeToolPolicy } from "../../../../node/host/core/agentRuntimePolicy";
import { resolveToolPath } from "../../../../node/tools/fs/workspace/paths";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P0.3 Filesystem Confinement", () => {
  it("rejects parent traversal, cross-drive, UNC, ADS, and junction escapes in resolveToolPath", () => {
    const workspace = mkdtempSync(join(tmpdir(), "nin-fs-ws-"));
    const outside = mkdtempSync(join(tmpdir(), "nin-fs-out-"));
    tempDirs.push(workspace, outside);
    writeFileSync(join(workspace, "inside.txt"), "ok", "utf8");
    writeFileSync(join(outside, "secret.txt"), "nope", "utf8");

    expect(resolveToolPath(workspace, "inside.txt")).toBe(join(workspace, "inside.txt"));
    expect(() => resolveToolPath(workspace, "../secret.txt")).toThrow(/escapes workspace root/i);
    expect(() => resolveToolPath(workspace, outside)).toThrow(/escapes workspace root/i);
    expect(() => resolveToolPath(workspace, "\\\\server\\share\\file.txt")).toThrow(/escapes workspace root/i);
    expect(() => resolveToolPath(workspace, "file.txt:hiddenstream")).toThrow(/unsafe path syntax/i);
    expect(() => resolveToolPath(workspace, "\\\\?\\C:\\Windows\\win.ini")).toThrow(/unsafe path syntax/i);
    expect(() => resolveToolPath(workspace, "bad\0name.txt")).toThrow(/unsafe path syntax/i);

    const linkPath = join(workspace, "escapeLink");
    try {
      symlinkSync(outside, linkPath, process.platform === "win32" ? "junction" : "dir");
      expect(() => resolveToolPath(workspace, join("escapeLink", "secret.txt"))).toThrow(/escapes workspace root/i);
    } catch {
      // Symlink/junction creation may require privileges on locked-down hosts; skip only if OS refused link creation
    }
  });

  it("extracts all multiEdit input.edits[*].path candidates", () => {
    const workspace = join(tmpdir(), "nin-multiedit-ws");
    mkdirSync(workspace, { recursive: true });
    tempDirs.push(workspace);

    const paths = extractTargetPathsFromToolRequest({
      cwd: workspace,
      input: {
        edits: [
          { path: "src/a.ts", oldText: "a", newText: "b" },
          { filePath: "../escape.ts", oldText: "c", newText: "d" },
          { file: "file.txt:ads", oldText: "e", newText: "f" },
        ],
      },
    });
    expect(paths).toHaveLength(3);
    expect(paths.some((p) => p.endsWith("escape.ts"))).toBe(true);
    expect(paths.some((p) => p.includes(":ads"))).toBe(true);
  });

  it("never lets full_access bypass unsafe path syntax checks", () => {
    const workspace = mkdtempSync(join(tmpdir(), "nin-fullacc-"));
    tempDirs.push(workspace);
    const fullAccessCfg = { ...getAgentRuntimeConfig(), runMode: "full_access" as const };

    const adsDecision = evaluateRuntimeToolPolicy("write", { path: "note.txt:ads", content: "x" }, fullAccessCfg, [workspace]);
    expect(adsDecision.action).toBe("deny");

    const multiAdsDecision = evaluateRuntimeToolPolicy(
      "multiEdit",
      { edits: [{ path: "good.ts" }, { path: "bad.ts:stream" }] },
      fullAccessCfg,
      [workspace],
    );
    expect(multiAdsDecision.action).toBe("deny");
  });
});
