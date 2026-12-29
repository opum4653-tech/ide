/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  resetAgentRuntimeConfigCacheForTest,
  updateAgentRuntimeConfig,
} from "../../../../agent/agentRuntimeConfig";
import {
  resetExecutionScopeCacheForTest,
  setExecutionScope,
} from "../../../executionScope";
import { readDirectoryListing, resolveReadCandidatePath } from "../../read/readDirectory";
import {
  isSensitiveFilePath,
  isUnsafePathSyntax,
  isWithinRoot,
  normalizeInputToolPath,
  resolveToolPath,
} from "../paths";
import { resolveScopedToolPath } from "../scopedPaths";

describe("Windows & MSYS path normalization + scoped access", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    resetAgentRuntimeConfigCacheForTest(null);
    resetExecutionScopeCacheForTest(null);
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("normalizes MSYS /C:/..., /c/..., /mnt/c/..., and /cygdrive/c/... paths on win32", () => {
    expect(normalizeInputToolPath("/C:/Users/Sajala/Downloads/imei/mtk.py", "win32")).toBe(
      "C:/Users/Sajala/Downloads/imei/mtk.py",
    );
    expect(normalizeInputToolPath("/c/Users/Sajala/Downloads/imei", "win32")).toBe(
      "C:/Users/Sajala/Downloads/imei",
    );
    expect(normalizeInputToolPath("/mnt/d/work/repo", "win32")).toBe("D:/work/repo");
    expect(normalizeInputToolPath("/cygdrive/e/code/app.ts", "win32")).toBe("E:/code/app.ts");
  });

  it("keeps NTFS ADS, drive-relative, and Win32 device namespace paths rejected", () => {
    expect(isUnsafePathSyntax("\\\\?\\C:\\repo\\file.txt")).toBe(true);
    expect(isUnsafePathSyntax("C:relative.txt")).toBe(true);
    expect(isUnsafePathSyntax("C:\\repo\\file.txt:hidden")).toBe(true);
    if (process.platform === "win32") {
      expect(isUnsafePathSyntax("/C:/Users/Sajala/Downloads/imei/mtk.py")).toBe(false);
    }
  });

  it("resolves workspace and authorized external paths safely under Full Access vs restricted scope", async () => {
    const base = mkdtempSync(join(tmpdir(), "ninsor-paths-"));
    tempDirs.push(base);
    const dbPath = join(base, "settings.sqlite");
    resetAgentRuntimeConfigCacheForTest(dbPath);
    resetExecutionScopeCacheForTest(dbPath);

    const workspace = join(base, "workspace");
    const external = join(base, "external");
    mkdirSync(workspace, { recursive: true });
    mkdirSync(external, { recursive: true });
    const externalFile = join(external, "mtk.py");
    const externalEnv = join(external, ".env");
    writeFileSync(externalFile, "print('ok')\n", "utf8");
    writeFileSync(externalEnv, "SECRET=1\n", "utf8");

    expect(() => resolveToolPath(workspace, externalFile)).toThrow(/escapes workspace root/i);
    expect(isWithinRoot(workspace, join(workspace, "src", "a.ts"))).toBe(true);
    expect(isSensitiveFilePath(externalEnv)).toBe(true);

    setExecutionScope("ask");
    updateAgentRuntimeConfig({ runMode: "ask", readAccess: "workspace" });
    expect(() => resolveScopedToolPath(workspace, externalFile, { mode: "read" })).toThrow(
      /escapes workspace root/i,
    );

    updateAgentRuntimeConfig({ runMode: "full_access", autoShieldSensitiveFiles: true });
    expect(resolveScopedToolPath(workspace, externalFile, { mode: "read" })).toBe(externalFile);
    expect(() => resolveScopedToolPath(workspace, externalEnv, { mode: "read" })).toThrow(
      /Sensitive external file blocked/i,
    );

    if (process.platform === "win32") {
      const msysLike = `/${externalFile.replace(/\\/g, "/")}`;
      expect(resolveReadCandidatePath(msysLike, workspace)).toBe(externalFile);
      expect(resolveScopedToolPath(workspace, msysLike, { mode: "read" })).toBe(externalFile);
    }

    const dirListing = await readDirectoryListing(external);
    expect(dirListing?.details.kind).toBe("directory");
    expect(dirListing?.content[0]?.text).toContain("mtk.py");
  });
});
