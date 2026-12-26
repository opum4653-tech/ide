/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isUnsafePathSyntax, isWithinRoot, resolveToolPath } from "../../../../node/tools/fs/workspace/paths";
import {
  areAllPathsWithinProjects,
  extractTargetPathsFromToolRequest,
  isPathWithinProjects,
} from "../../../../../../code/electronMain/host/core/executionScope";
import { updateAgentRuntimeConfig } from "../../../../node/host/core/agentRuntimeConfig";
import { evaluateRuntimeToolPolicy } from "../../../../node/host/core/agentRuntimePolicy";

describe("Workspace path restriction hardening (Windows, junctions, symlinks, ADS)", () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it("blocks Windows unsafe path syntax, ADS streams, drive-relative traps, and cross-drive escapes", () => {
    expect(isUnsafePathSyntax("foo\0bar")).toBe(true);
    expect(isUnsafePathSyntax("\\\\?\\C:\\repo\\file.txt")).toBe(true);
    expect(isUnsafePathSyntax("\\\\.\\PhysicalDrive0")).toBe(true);
    expect(isUnsafePathSyntax("C:relative.txt")).toBe(true);
    expect(isUnsafePathSyntax("C:\\repo\\file.txt:hidden")).toBe(true);
    expect(isUnsafePathSyntax("file.txt::$DATA")).toBe(true);
    expect(() => resolveToolPath("C:\\repo", "file.txt:ads")).toThrow("Unsafe path syntax");

    if (process.platform === "win32") {
      expect(isWithinRoot("C:\\repo", "c:/repo/src/app.ts")).toBe(true);
      expect(isWithinRoot("C:\\repo", "C:\\repo2\\src\\app.ts")).toBe(false);
      expect(isWithinRoot("C:\\repo", "D:\\repo\\src\\app.ts")).toBe(false);
      expect(isWithinRoot("C:\\repo", "C:\\repo\\a.txt:stream")).toBe(false);
      expect(isWithinRoot("C:\\repo", "\\\\server\\share\\file.txt")).toBe(false);
    }
  });

  it("blocks junction and symlink escapes including non-existent nested targets while allowing in-root links", () => {
    const base = mkdtempSync(join(os.tmpdir(), "app-path-hardening-"));
    dirs.push(base);
    const repoRoot = join(base, "repo");
    const outsideDir = join(base, "outside");
    const internalTarget = join(repoRoot, "real-sub");
    mkdirSync(repoRoot, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    mkdirSync(internalTarget, { recursive: true });
    writeFileSync(join(outsideDir, "secret.txt"), "secret", "utf8");

    const escapeLink = join(repoRoot, "escape-link");
    const internalLink = join(repoRoot, "internal-link");
    const linkType = process.platform === "win32" ? "junction" : "dir";
    symlinkSync(outsideDir, escapeLink, linkType);
    symlinkSync(internalTarget, internalLink, linkType);

    expect(isWithinRoot(repoRoot, join(escapeLink, "secret.txt"))).toBe(false);
    expect(isWithinRoot(repoRoot, join(escapeLink, "new-dir", "payload.ts"))).toBe(false);
    expect(isWithinRoot(repoRoot, join(internalLink, "inside.ts"))).toBe(true);
    expect(isPathWithinProjects(join(escapeLink, "payload.ts"), [repoRoot])).toBe(false);
    expect(isPathWithinProjects(join(internalLink, "inside.ts"), [repoRoot])).toBe(true);
  });

  it("enforces multi-path and relative-traversal policies while preserving readAccess system mode", () => {
    const base = mkdtempSync(join(os.tmpdir(), "app-policy-paths-"));
    dirs.push(base);
    const repoRoot = join(base, "repo");
    const outsideDir = join(base, "outside");
    mkdirSync(repoRoot, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });

    const extracted = extractTargetPathsFromToolRequest({
      cwd: repoRoot,
      input: { source: "src/a.ts", destination: "../outside/leak.ts" },
    });
    expect(extracted.length).toBe(2);
    expect(areAllPathsWithinProjects(extracted, [repoRoot]).ok).toBe(false);

    const cfg = updateAgentRuntimeConfig({
      runMode: "auto_review",
      externalFileProtection: true,
      readAccess: "system",
      allowlists: { shell: [], mcp: [], fetch: [], read: [] },
    });

    // Multi-path write/copy escaping via destination must trigger External-File Protection
    expect(
      evaluateRuntimeToolPolicy("fsCopy", { source: "a.ts", destination: "../outside/b.ts" }, cfg, [repoRoot]).action,
    ).toBe("ask");

    // Legitimate readAccess === "system" must still allow outside reads
    expect(evaluateRuntimeToolPolicy("read", { path: join(outsideDir, "sys.txt") }, cfg, [repoRoot]).action).toBe(
      "allow",
    );
  });
});
