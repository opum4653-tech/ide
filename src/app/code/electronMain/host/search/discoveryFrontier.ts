/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { lstat, stat } from "node:fs/promises";
import { extname } from "node:path";
import {
  CodebaseDiscoveryStore,
  type CodebaseIndexStore,
  type DiscoveryDirRecord,
  type DiscoveryRunStatus,
  type FileSearchState,
  type FileSemanticState,
  type FileStateInput,
} from "@app/storage";
import { getAgentRuntimeConfig } from "../../../../../../packages/agents/main/src/core/agentRuntimeConfig";
import { isWithinRoot, resolveRealPath } from "../../../../../../packages/agents/tools/src/fs/workspace/paths";
import { enumerateSingleDirectoryRaw } from "./ripgrepAdapter";
import { inspectDirectoryFsIdentity, normalizePathIdentityKey, resolveCanonicalRootIdentity } from "./rootIdentity";

export interface DiscoveryFrontierOptions {
  leaseOwner?: string;
  leaseTtlMs?: number;
  heartbeatMs?: number;
  batchSize?: number;
  concurrency?: number;
  maxAttempts?: number;
  maxIndexableFileBytes?: number;
  resumeIncomplete?: boolean;
  includeIgnored?: boolean;
  ignoreSymlinks?: boolean;
  isTextFile?: (relPath: string) => boolean;
  codebaseStore?: CodebaseIndexStore;
  onDirectoryProcessed?: (dir: DiscoveryDirRecord, workerId: string) => Promise<void> | void;
  signal?: AbortSignal;
}

export interface DiscoveryFrontierResult {
  runId: string;
  rootKey: string;
  canonicalRootPath: string;
  generation: number;
  resumed: boolean;
  status: DiscoveryRunStatus;
  deletedCount: number;
  skippedProtectedCount: number;
}

const DEFAULT_TEXT_EXTS = new Set([
  ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
  ".py", ".php", ".go", ".rs", ".java", ".kt", ".cs", ".c", ".cpp", ".h", ".hpp",
  ".rb", ".swift", ".sql", ".sh", ".ps1", ".json", ".yaml", ".yml", ".toml", ".md", ".css", ".html", ".xml", ".txt",
]);

function extractErrCode(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string") {
    return (err as { code: string }).code;
  }
  return "IO_ERROR";
}

function defaultIsTextFile(relPath: string): boolean {
  const ext = extname(relPath).toLowerCase();
  if (!ext) return false;
  return DEFAULT_TEXT_EXTS.has(ext);
}

/**
 * Authoritative SQLite-owned bounded-memory directory discovery coordinator.
 * Workers claim small leases of queued/expired directories, stream single-level entries,
 * revalidate symlinks/junctions immediately before descent, and preserve prior data
 * conservatively until complete-generation finalization.
 */
export async function runDiscoveryFrontier(
  store: CodebaseDiscoveryStore,
  rawRoot: string,
  options: DiscoveryFrontierOptions = {},
): Promise<DiscoveryFrontierResult> {
  const identity = resolveCanonicalRootIdentity(rawRoot);
  const rootInspect = await inspectDirectoryFsIdentity(
    identity.canonicalRootPath,
    identity.canonicalRootPath,
    identity.caseSensitiveVolume,
  );
  if (!rootInspect.isWithinRoot) {
    throw new Error(`Workspace root failed confinement validation: ${rawRoot}`);
  }

  const started = await store.startOrResumeRun({
    rootKey: identity.rootKey,
    canonicalTarget: rootInspect.canonicalTarget,
    platformPathKey: rootInspect.platformPathKey,
    fsIdentityKey: rootInspect.fsIdentityKey,
    resumeIncomplete: options.resumeIncomplete,
  });
  const { run, resumed } = started;

  const baseOwner = options.leaseOwner ?? `worker-${randomUUID().slice(0, 8)}`;
  const leaseTtlMs = Math.max(250, options.leaseTtlMs ?? 15_000);
  const heartbeatMs = Math.max(50, Math.min(Math.floor(leaseTtlMs / 3), options.heartbeatMs ?? 4_000));
  const batchSize = Math.max(1, Math.min(64, options.batchSize ?? 16));
  const workerCount = Math.max(1, Math.min(4, options.concurrency ?? 2));
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const maxFileBytes = Math.max(1024, options.maxIndexableFileBytes ?? 300_000);
  const ignoreSymlinks = options.ignoreSymlinks ?? getAgentRuntimeConfig().ignoreSymlinks;
  const isTextFile = options.isTextFile ?? defaultIsTextFile;

  const activeWorkNotify: Array<() => void> = [];
  const wakeWaiters = () => {
    while (activeWorkNotify.length > 0) {
      activeWorkNotify.pop()?.();
    }
  };
  let activeWorkersProcessing = 0;

  const processSingleClaimedDir = async (dir: DiscoveryDirRecord, workerOwner: string): Promise<void> => {
    // Revalidate canonical target & confinement immediately before opening directory
    let reval: Awaited<ReturnType<typeof inspectDirectoryFsIdentity>>;
    try {
      reval = await inspectDirectoryFsIdentity(
        identity.canonicalRootPath,
        dir.canonicalTarget,
        identity.caseSensitiveVolume,
      );
    } catch (err) {
      const code = extractErrCode(err);
      if (code === "EACCES" || code === "EPERM") {
        await store.completeClaimedDirectory({
          dirId: dir.dirId,
          leaseOwner: workerOwner,
          outcome: "inaccessible",
          errorMessage: code,
        });
        return;
      }
      if (code === "ENOENT" || code === "ENOTDIR") {
        await store.completeClaimedDirectory({
          dirId: dir.dirId,
          leaseOwner: workerOwner,
          outcome: "done",
        });
        return;
      }
      await store.completeClaimedDirectory({
        dirId: dir.dirId,
        leaseOwner: workerOwner,
        outcome: "transient_error",
        errorMessage: code,
        maxAttempts,
      });
      return;
    }

    if (!reval.isWithinRoot) {
      await store.completeClaimedDirectory({
        dirId: dir.dirId,
        leaseOwner: workerOwner,
        outcome: "excluded_by_policy",
        errorMessage: "escapes_workspace_root",
      });
      return;
    }

    let entries: Awaited<ReturnType<typeof enumerateSingleDirectoryRaw>>;
    try {
      entries = await enumerateSingleDirectoryRaw({
        canonicalRootPath: identity.canonicalRootPath,
        canonicalDirPath: reval.canonicalTarget,
        canonicalRel: dir.canonicalRel,
        includeIgnored: options.includeIgnored,
      });
    } catch (err) {
      const code = extractErrCode(err);
      if (code === "EACCES" || code === "EPERM") {
        await store.completeClaimedDirectory({
          dirId: dir.dirId,
          leaseOwner: workerOwner,
          outcome: "inaccessible",
          errorMessage: code,
        });
        return;
      }
      if (code === "ENOENT" || code === "ENOTDIR") {
        await store.completeClaimedDirectory({
          dirId: dir.dirId,
          leaseOwner: workerOwner,
          outcome: "done",
        });
        return;
      }
      await store.completeClaimedDirectory({
        dirId: dir.dirId,
        leaseOwner: workerOwner,
        outcome: "transient_error",
        errorMessage: code,
        maxAttempts,
      });
      return;
    }

    const childDirs: Array<{
      canonicalRel: string;
      canonicalTarget: string;
      platformPathKey: string;
      fsIdentityKey: string;
      initialState?: "queued" | "excluded_by_policy" | "inaccessible";
      lastError?: string | null;
    }> = [];
    const files: FileStateInput[] = [];

    for (const entry of entries) {
      if (options.signal?.aborted) break;

      if (entry.isIgnored) {
        if (entry.isDirectory) {
          childDirs.push({
            canonicalRel: entry.relPath,
            canonicalTarget: entry.absPath,
            platformPathKey: normalizePathIdentityKey(entry.absPath, identity.caseSensitiveVolume),
            fsIdentityKey: `ignored:${entry.relPath}`,
            initialState: "excluded_by_policy",
            lastError: "ignored_by_rule",
          });
        } else if (entry.isFile) {
          files.push({
            relPath: entry.relPath,
            rawNameB64: entry.rawNameB64,
            discoveryState: "ignored",
          });
        }
        continue;
      }

      if (entry.isSymbolicLink) {
        let resolvedLinkTarget: string;
        try {
          resolvedLinkTarget = resolveRealPath(entry.absPath);
        } catch {
          files.push({
            relPath: entry.relPath,
            rawNameB64: entry.rawNameB64,
            discoveryState: "excluded_by_policy",
            lastAccessError: "broken_symlink",
          });
          continue;
        }
        if (!isWithinRoot(identity.canonicalRootPath, resolvedLinkTarget)) {
          childDirs.push({
            canonicalRel: entry.relPath,
            canonicalTarget: resolvedLinkTarget,
            platformPathKey: normalizePathIdentityKey(entry.absPath, identity.caseSensitiveVolume),
            fsIdentityKey: `escape:${entry.relPath}`,
            initialState: "excluded_by_policy",
            lastError: "symlink_escape",
          });
          continue;
        }
        const st = await stat(resolvedLinkTarget).catch(() => null);
        if (!st) {
          files.push({
            relPath: entry.relPath,
            rawNameB64: entry.rawNameB64,
            discoveryState: "excluded_by_policy",
            lastAccessError: "broken_symlink",
          });
          continue;
        }
        if (ignoreSymlinks) {
          if (st.isDirectory()) {
            childDirs.push({
              canonicalRel: entry.relPath,
              canonicalTarget: resolvedLinkTarget,
              platformPathKey: normalizePathIdentityKey(entry.absPath, identity.caseSensitiveVolume),
              fsIdentityKey: `symlink:${entry.relPath}`,
              initialState: "excluded_by_policy",
              lastError: "symlink_policy_disabled",
            });
          } else {
            files.push({
              relPath: entry.relPath,
              rawNameB64: entry.rawNameB64,
              discoveryState: "excluded_by_policy",
              lastAccessError: "symlink_policy_disabled",
            });
          }
          continue;
        }
        if (st.isDirectory()) {
          const subInspect = await inspectDirectoryFsIdentity(
            identity.canonicalRootPath,
            entry.absPath,
            identity.caseSensitiveVolume,
          ).catch(() => null);
          if (subInspect && subInspect.isWithinRoot) {
            childDirs.push({
              canonicalRel: entry.relPath,
              canonicalTarget: subInspect.canonicalTarget,
              platformPathKey: subInspect.platformPathKey,
              fsIdentityKey: subInspect.fsIdentityKey,
              initialState: "queued",
            });
          }
          continue;
        }
        if (st.isFile()) {
          files.push(classifyDiscoveredFile(entry.relPath, entry.rawNameB64, entry.isSensitiveOrBinary, st.size, Math.floor(st.mtimeMs), maxFileBytes, isTextFile));
        }
        continue;
      }

      if (entry.isDirectory) {
        try {
          const subInspect = await inspectDirectoryFsIdentity(
            identity.canonicalRootPath,
            entry.absPath,
            identity.caseSensitiveVolume,
          );
          if (!subInspect.isWithinRoot) {
            childDirs.push({
              canonicalRel: entry.relPath,
              canonicalTarget: subInspect.canonicalTarget,
              platformPathKey: subInspect.platformPathKey,
              fsIdentityKey: subInspect.fsIdentityKey,
              initialState: "excluded_by_policy",
              lastError: "escapes_workspace_root",
            });
          } else {
            childDirs.push({
              canonicalRel: entry.relPath,
              canonicalTarget: subInspect.canonicalTarget,
              platformPathKey: subInspect.platformPathKey,
              fsIdentityKey: subInspect.fsIdentityKey,
              initialState: "queued",
            });
          }
        } catch (err) {
          const code = extractErrCode(err);
          childDirs.push({
            canonicalRel: entry.relPath,
            canonicalTarget: entry.absPath,
            platformPathKey: normalizePathIdentityKey(entry.absPath, identity.caseSensitiveVolume),
            fsIdentityKey: `err:${entry.relPath}`,
            initialState: code === "EACCES" || code === "EPERM" ? "inaccessible" : "excluded_by_policy",
            lastError: code,
          });
        }
        continue;
      }

      if (entry.isFile) {
        if (entry.isSensitiveOrBinary) {
          files.push({
            relPath: entry.relPath,
            rawNameB64: entry.rawNameB64,
            discoveryState: "excluded_by_policy",
            searchState: "not_applicable",
            semanticState: "not_applicable",
          });
          continue;
        }
        try {
          const st = await lstat(entry.absPathLike);
          files.push(
            classifyDiscoveredFile(
              entry.relPath,
              entry.rawNameB64,
              false,
              st.size,
              Math.floor(st.mtimeMs),
              maxFileBytes,
              isTextFile,
            ),
          );
        } catch (err) {
          const code = extractErrCode(err);
          files.push({
            relPath: entry.relPath,
            rawNameB64: entry.rawNameB64,
            discoveryState: code === "EACCES" || code === "EPERM" ? "inaccessible" : "discovered",
            searchState: code === "EACCES" || code === "EPERM" ? "live_only" : "failed",
            semanticState: "not_applicable",
            lastAccessError: code,
          });
        }
      }
    }

    if (childDirs.length > 0) {
      await store.enqueueVisitedTargetsAndDirs({
        rootKey: identity.rootKey,
        runId: run.runId,
        generation: run.generation,
        dirs: childDirs,
      });
      wakeWaiters();
    }

    for (let offset = 0; offset < files.length; offset += 256) {
      await store.upsertDiscoveredFilesBatch({
        rootKey: identity.rootKey,
        generation: run.generation,
        files: files.slice(offset, offset + 256),
      });
    }

    await store.completeClaimedDirectory({
      dirId: dir.dirId,
      leaseOwner: workerOwner,
      outcome: "done",
    });
    if (options.onDirectoryProcessed) {
      await options.onDirectoryProcessed(dir, workerOwner);
    }
  };

  const runWorker = async (workerIdx: number): Promise<void> => {
    const workerOwner = workerCount === 1 ? baseOwner : `${baseOwner}-w${workerIdx}`;
    for (;;) {
      if (options.signal?.aborted) break;
      const claimed = await store.claimDirectoryBatch({
        rootKey: identity.rootKey,
        generation: run.generation,
        leaseOwner: workerOwner,
        leaseTtlMs,
        batchSize,
      });

      if (claimed.length === 0) {
        if (activeWorkersProcessing === 0) break;
        await new Promise<void>((resolveWait) => {
          const timer = setTimeout(resolveWait, 25);
          timer.unref?.();
          activeWorkNotify.push(() => {
            clearTimeout(timer);
            resolveWait();
          });
        });
        continue;
      }

      activeWorkersProcessing += 1;
      const dirIds = claimed.map((d) => d.dirId);
      const hb = setInterval(() => {
        void store.renewLeases({
          dirIds,
          leaseOwner: workerOwner,
          leaseTtlMs,
        });
      }, heartbeatMs);
      hb.unref?.();

      try {
        for (const dir of claimed) {
          if (options.signal?.aborted) {
            await store.releaseLeasesOnCancel({ runId: run.runId, leaseOwner: workerOwner });
            break;
          }
          await processSingleClaimedDir(dir, workerOwner);
        }
      } finally {
        clearInterval(hb);
        activeWorkersProcessing -= 1;
        wakeWaiters();
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, (_, idx) => runWorker(idx)));

  const finalized = await store.finalizeDiscoveryGeneration({
    rootKey: identity.rootKey,
    runId: run.runId,
    generation: run.generation,
    aborted: Boolean(options.signal?.aborted),
  });

  if (options.codebaseStore && finalized.deletedPaths.length > 0) {
    for (let offset = 0; offset < finalized.deletedPaths.length; offset += 256) {
      await options.codebaseStore.deleteFilesBatch(
        identity.rootKey,
        finalized.deletedPaths.slice(offset, offset + 256),
      );
    }
  }

  return {
    runId: run.runId,
    rootKey: identity.rootKey,
    canonicalRootPath: identity.canonicalRootPath,
    generation: run.generation,
    resumed,
    status: finalized.status,
    deletedCount: finalized.deletedPaths.length,
    skippedProtectedCount: finalized.skippedProtectedCount,
  };
}

function classifyDiscoveredFile(
  relPath: string,
  rawNameB64: string | null,
  isSensitiveOrBinary: boolean,
  sizeBytes: number,
  mtimeMs: number,
  maxIndexableBytes: number,
  isTextFile: (relPath: string) => boolean,
): FileStateInput {
  if (isSensitiveOrBinary || rawNameB64 !== null) {
    return {
      relPath,
      rawNameB64,
      discoveryState: rawNameB64 !== null ? "discovered" : "excluded_by_policy",
      searchState: rawNameB64 !== null ? "live_only" : "not_applicable",
      semanticState: "not_applicable",
      sizeBytes,
      mtimeMs,
    };
  }
  const indexable = sizeBytes > 0 && sizeBytes <= maxIndexableBytes && isTextFile(relPath);
  const searchState: FileSearchState = indexable ? "pending" : "live_only";
  const semanticState: FileSemanticState = indexable ? "pending" : "not_applicable";
  return {
    relPath,
    rawNameB64: null,
    discoveryState: "discovered",
    searchState,
    semanticState,
    sizeBytes,
    mtimeMs,
  };
}
