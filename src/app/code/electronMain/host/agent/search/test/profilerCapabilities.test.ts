/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { classifyRepoScaleBand, profileWorkspaceRepository, resetRepositoryProfilerForTests } from "../repoProfiler";
import { probeSearchCapabilities, resetCapabilityRegistryForTests } from "../capabilityRegistry";
import { clearRootIdentityCacheForTests, normalizePathIdentityKey, resolveCanonicalRootIdentity } from "../rootIdentity";
import { getUnifiedSearchEngine, resetUnifiedSearchEngineForTests } from "../searchEngine";

const tempDirs: string[] = [];

function makeTempDir(prefix = "app-p2-prof-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  resetRepositoryProfilerForTests();
  resetCapabilityRegistryForTests();
  clearRootIdentityCacheForTests();
  resetUnifiedSearchEngineForTests();
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

describe("Phase 2 Stop Gate — RepositoryProfiler, Metadata-Only CapabilityRegistry & Volume Identity", () => {
  it("hydrates exact repository scale counts from PathIndex (clearing truncated preview) and classifies scale bands", async () => {
    expect(classifyRepoScaleBand(120)).toBe("tiny");
    expect(classifyRepoScaleBand(500)).toBe("medium");
    expect(classifyRepoScaleBand(5_000)).toBe("large");
    expect(classifyRepoScaleBand(50_000)).toBe("massive");

    const repo = makeTempDir("app-p2-repo-");
    const cacheDir = makeTempDir("app-p2-cache-");
    mkdirSync(join(repo, "src"), { recursive: true });
    writeFileSync(join(repo, "package.json"), JSON.stringify({ name: "sample-p2", version: "1.0.0" }));
    writeFileSync(join(repo, "tsconfig.json"), JSON.stringify({ compilerOptions: { noEmit: true } }));
    for (let i = 0; i < 12; i += 1) {
      writeFileSync(join(repo, "src", `mod_${i}.ts`), `export const n_${i} = ${i};\n`);
    }

    const ws = getUnifiedSearchEngine().getOrCreateWorkspace(repo, cacheDir);
    await ws.pathIndex.ensureBuilt({ force: true });

    const profile = await profileWorkspaceRepository(repo, { allowWorkerScan: false, force: true });
    expect(profile.projectName).toBe("sample-p2");
    expect(profile.totalFiles).toBe(14);
    expect(profile.countsExact).toBe(true);
    expect(profile.truncatedPreview).toBe(false);
    expect(profile.scaleBand).toBe("tiny");
    expect(profile.manifestMarkers).toContain("package.json");
    expect(profile.manifestMarkers).toContain("tsconfig.json");
  });

  it("probes actual installed runtime versions, sandbox readiness, and canonical tool catalog metadata without a second registry", () => {
    const repo = makeTempDir("app-p2-cap-");
    const snap = probeSearchCapabilities(repo, { force: true });

    expect(snap.runtimes.node.available).toBe(true);
    expect(snap.runtimes.node.version).toMatch(/^v\d+\./);
    expect(snap.runtimes.ripgrep.available).toBe(true);
    expect(snap.runtimes.git.available).toBe(true);
    expect(snap.runtimes.typescript.available).toBe(true);
    expect(snap.sandbox.quickjsTier1Available).toBe(true);
    expect(snap.toolCatalog.canonicalOwner).toBe("tools/router/toolSearch");
    expect(snap.toolCatalog.domainPacks).toContain("ast");
    expect(snap.toolCatalog.coreToolCountAgent).toBeGreaterThan(10);

    if (process.platform === "win32") {
      expect(snap.sandbox.windowsSandboxAvailable).toBe(true);
      expect(snap.sandbox.osEnforcementReady).toBe(true);
      expect(snap.runtimes.powershell.available).toBe(true);
    }
  });

  it("enforces volume-aware APFS/Windows/POSIX case sensitivity and NFC Unicode normalization in rootIdentity", () => {
    const sensitiveA = normalizePathIdentityKey("/Volumes/CaseAPFS/Repo", true);
    const sensitiveB = normalizePathIdentityKey("/Volumes/CaseAPFS/repo", true);
    expect(sensitiveA).not.toBe(sensitiveB);

    const insensitiveA = normalizePathIdentityKey("/Volumes/DefaultAPFS/Repo", false);
    const insensitiveB = normalizePathIdentityKey("/Volumes/DefaultAPFS/repo", false);
    expect(insensitiveA).toBe(insensitiveB);

    // Unicode NFD vs NFC maps to the exact same canonical NFC root key
    const nfc = normalizePathIdentityKey("/repo/caf\u00e9", true);
    const nfd = normalizePathIdentityKey("/repo/cafe\u0301", true);
    expect(nfc).toBe(nfd);

    const repo = makeTempDir("app-p2-id-");
    const id = resolveCanonicalRootIdentity(repo);
    expect(id.rootKey.length).toBeGreaterThan(0);
    expect(id.rootStorageId).toMatch(/^[a-f0-9]{24}$/);
  });
});
