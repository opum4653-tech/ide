/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync } from "node:fs";
import { lstat, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { isUnsafePathSyntax, isWithinRoot, resolveRealPath } from "../tools/fs/paths";

export interface CanonicalRootIdentity {
  /** Verified canonical filesystem path for confinement and OS I/O (never a hash). */
  canonicalRootPath: string;
  /** Single canonical key reused across SQLite tables, PathIndex, TrigramIndex, and SearchEngine. */
  rootKey: string;
  /** SHA-256 disk directory identifier (never passed to path confinement). */
  rootStorageId: string;
  /** Legacy SHA-1 folder name for idempotent v1 cache lookup/migration. */
  legacySha1RootId: string;
  /** Whether the mounted volume at canonicalRootPath is case-sensitive. */
  caseSensitiveVolume: boolean;
}

export interface DirectoryFsInspection {
  canonicalTarget: string;
  platformPathKey: string;
  fsIdentityKey: string;
  isSymbolicLink: boolean;
  isWithinRoot: boolean;
}

const volumeCaseCache = new Map<string, boolean>();

function toggleFirstAsciiLetter(name: string): string | null {
  for (let i = 0; i < name.length; i += 1) {
    const ch = name[i]!;
    if (ch >= "a" && ch <= "z") {
      return name.slice(0, i) + ch.toUpperCase() + name.slice(i + 1);
    }
    if (ch >= "A" && ch <= "Z") {
      return name.slice(0, i) + ch.toLowerCase() + name.slice(i + 1);
    }
  }
  return null;
}

function sameFileIdentity(aPath: string, bPath: string): boolean | null {
  try {
    const sa = lstatSync(aPath, { bigint: true });
    const sb = lstatSync(bPath, { bigint: true });
    if (sa.ino !== 0n && sb.ino !== 0n) {
      return sa.dev === sb.dev && sa.ino === sb.ino;
    }
    return true;
  } catch {
    return null;
  }
}

/**
 * Probes case sensitivity on the actual mounted filesystem volume rather than assuming
 * OS-wide behavior (e.g. default APFS is case-insensitive, case-sensitive APFS is distinct).
 */
export function probeVolumeCaseSensitivity(canonicalRoot: string): boolean {
  const cached = volumeCaseCache.get(canonicalRoot);
  if (cached !== undefined) return cached;

  let detected: boolean | null = null;
  if (existsSync(canonicalRoot)) {
    const base = basename(canonicalRoot);
    const parent = dirname(canonicalRoot);
    const toggledRoot = toggleFirstAsciiLetter(base);
    if (toggledRoot && parent && parent !== canonicalRoot) {
      const same = sameFileIdentity(canonicalRoot, join(parent, toggledRoot));
      if (same !== null) {
        detected = !same;
      } else {
        // Alt-cased name ENOENT on an existing directory proves case-sensitive lookup
        detected = true;
      }
    }

    if (detected === null) {
      try {
        const entries = readdirSync(canonicalRoot);
        for (const name of entries.slice(0, 16)) {
          const toggled = toggleFirstAsciiLetter(name);
          if (!toggled) continue;
          const origPath = join(canonicalRoot, name);
          const altPath = join(canonicalRoot, toggled);
          const same = sameFileIdentity(origPath, altPath);
          detected = same === null ? true : !same;
          break;
        }
      } catch {
        // Fall through to safe platform baseline
      }
    }
  }

  const finalResult = detected ?? (process.platform === "linux");
  if (volumeCaseCache.size >= 128) {
    const oldest = volumeCaseCache.keys().next().value;
    if (oldest !== undefined) volumeCaseCache.delete(oldest);
  }
  volumeCaseCache.set(canonicalRoot, finalResult);
  return finalResult;
}

export function normalizePathIdentityKey(targetPath: string, caseSensitive: boolean): string {
  const nfc = targetPath.normalize("NFC");
  return caseSensitive ? nfc : nfc.toLowerCase();
}

export function resolveCanonicalRootIdentity(rawRoot: string): CanonicalRootIdentity {
  if (isUnsafePathSyntax(rawRoot)) {
    throw new Error(`Unsafe workspace root syntax rejected: ${rawRoot}`);
  }
  const absRaw = resolve(rawRoot);
  const canonicalRootPath = resolveRealPath(absRaw);
  const caseSensitiveVolume = probeVolumeCaseSensitivity(canonicalRootPath);
  const rootKey = normalizePathIdentityKey(canonicalRootPath, caseSensitiveVolume);
  const rootStorageId = createHash("sha256").update(rootKey).digest("hex").slice(0, 24);
  const legacySha1RootId = createHash("sha1").update(absRaw).digest("hex").slice(0, 16);
  return {
    canonicalRootPath,
    rootKey,
    rootStorageId,
    legacySha1RootId,
    caseSensitiveVolume,
  };
}

/**
 * Inspects filesystem identity (POSIX dev+ino, Windows volume+fileId when non-zero,
 * with canonical realpath fallback) and revalidates root confinement before descent.
 */
export async function inspectDirectoryFsIdentity(
  canonicalRootPath: string,
  candidateAbsPath: string,
  caseSensitiveVolume: boolean,
): Promise<DirectoryFsInspection> {
  if (isUnsafePathSyntax(candidateAbsPath)) {
    throw new Error(`Unsafe path syntax rejected: ${candidateAbsPath}`);
  }
  const linkInfo = await lstat(candidateAbsPath, { bigint: true });
  const isSymbolicLink = linkInfo.isSymbolicLink();
  const canonicalTarget = resolveRealPath(candidateAbsPath);
  const withinRoot = isWithinRoot(canonicalRootPath, canonicalTarget);
  const platformPathKey = normalizePathIdentityKey(canonicalTarget, caseSensitiveVolume);

  let fsIdentityKey = `path:${platformPathKey}`;
  try {
    const targetInfo = isSymbolicLink ? await stat(canonicalTarget, { bigint: true }) : linkInfo;
    if (targetInfo.ino !== 0n) {
      fsIdentityKey = `dev:${targetInfo.dev.toString()}:ino:${targetInfo.ino.toString()}`;
    }
  } catch {
    // Broken link or transient stat error keeps canonical path key
  }

  return {
    canonicalTarget,
    platformPathKey,
    fsIdentityKey,
    isSymbolicLink,
    isWithinRoot: withinRoot,
  };
}

export function clearRootIdentityCacheForTests(): void {
  volumeCaseCache.clear();
}
