/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readdir, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { SqliteDriver } from "@app/storage";

export interface CompactRootManifest {
  formatVersion: 2;
  kind: "path" | "trigram";
  rootKey: string;
  rootStorageId: string;
  generation: number;
  totalDocs: number;
  unitCount: number;
  catalogFile: string;
  catalogSha256: string;
  bloomEnabled: boolean;
  headRevision?: string;
  builtAt: number;
}

export interface ReaderPinHandle {
  readerId: string;
  indexDir: string;
  rootKey: string;
  generation: number;
  released: boolean;
}

const inProcessPins = new Map<string, Map<number, number>>();

function pinCountForGeneration(indexDir: string, generation: number): number {
  return inProcessPins.get(indexDir)?.get(generation) ?? 0;
}

function incrementLocalPin(indexDir: string, generation: number): void {
  let byGen = inProcessPins.get(indexDir);
  if (!byGen) {
    byGen = new Map<number, number>();
    inProcessPins.set(indexDir, byGen);
  }
  byGen.set(generation, (byGen.get(generation) ?? 0) + 1);
}

function decrementLocalPin(indexDir: string, generation: number): void {
  const byGen = inProcessPins.get(indexDir);
  if (!byGen) return;
  const next = (byGen.get(generation) ?? 0) - 1;
  if (next > 0) {
    byGen.set(generation, next);
  } else {
    byGen.delete(generation);
    if (byGen.size === 0) inProcessPins.delete(indexDir);
  }
}

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

async function trySyncParentDirectory(dirPath: string): Promise<void> {
  if (process.platform === "win32") {
    // Windows NTFS does not support POSIX fsync on directory handles cleanly
    return;
  }
  let dh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    dh = await open(dirPath, "r");
    await dh.sync();
  } catch {
    // Ignore on filesystems that disallow directory fsync
  } finally {
    await dh?.close().catch(() => undefined);
  }
}

/**
 * Durable write sequence: temp write -> FileHandle.sync() -> atomic rename -> parent-dir sync.
 */
export async function atomicWriteWithFsync(
  targetPath: string,
  data: Uint8Array | string,
): Promise<{ sha256: string; bytes: number }> {
  const dir = dirname(targetPath);
  await mkdir(dir, { recursive: true });
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const sha256 = sha256Hex(buf);
  const tmpPath = join(dir, `.${basename(targetPath)}.tmp.${randomUUID()}`);

  const fh = await open(tmpPath, "w");
  try {
    let written = 0;
    while (written < buf.length) {
      const res = await fh.write(buf, written, buf.length - written);
      written += res.bytesWritten;
    }
    await fh.sync();
  } finally {
    await fh.close();
  }

  await rename(tmpPath, targetPath);
  await trySyncParentDirectory(dir);
  return { sha256, bytes: buf.byteLength };
}

export function generationDirPath(baseDir: string, generation: number): string {
  return join(baseDir, `gen_${generation}`);
}

export async function readCompactManifest(
  manifestPath: string,
): Promise<CompactRootManifest | null> {
  if (!existsSync(manifestPath)) return null;
  try {
    const raw = await readFile(manifestPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<CompactRootManifest>;
    if (
      parsed.formatVersion !== 2 ||
      typeof parsed.generation !== "number" ||
      typeof parsed.rootKey !== "string" ||
      typeof parsed.catalogFile !== "string" ||
      typeof parsed.catalogSha256 !== "string"
    ) {
      return null;
    }
    return parsed as CompactRootManifest;
  } catch {
    return null;
  }
}

export async function stageSqliteGeneration(
  driver: SqliteDriver | undefined,
  rootKey: string,
  generation: number,
  status: "staging" | "staged_verified",
  catalogSha256?: string,
  totalDocs = 0,
): Promise<void> {
  if (!driver) return;
  const now = Date.now();
  await driver.runExclusive((db) => {
    db.prepare(
      `INSERT INTO codebase_index_generations(root_key, generation, status, catalog_sha256, total_docs, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(root_key, generation) DO UPDATE SET
         status = excluded.status,
         catalog_sha256 = COALESCE(excluded.catalog_sha256, codebase_index_generations.catalog_sha256),
         total_docs = excluded.total_docs,
         updated_at = excluded.updated_at`,
    ).run(rootKey, generation, status, catalogSha256 ?? null, totalDocs, now);
  });
}

export async function reconcileSqliteActiveGeneration(
  driver: SqliteDriver | undefined,
  rootKey: string,
  activeGeneration: number,
): Promise<void> {
  if (!driver) return;
  const now = Date.now();
  await driver.runExclusive((db) => {
    db.prepare(
      `UPDATE codebase_index_generations
       SET status = 'superseded', updated_at = ?
       WHERE root_key = ? AND generation < ? AND status = 'active'`,
    ).run(now, rootKey, activeGeneration);
    db.prepare(
      `UPDATE codebase_index_generations
       SET status = 'active', updated_at = ?
       WHERE root_key = ? AND generation = ?`,
    ).run(now, rootKey, activeGeneration);
  });
}

export async function acquireReaderPin(
  indexDir: string,
  rootKey: string,
  generation: number,
  driver?: SqliteDriver,
  ttlMs = 30_000,
): Promise<ReaderPinHandle> {
  const readerId = randomUUID();
  incrementLocalPin(indexDir, generation);
  if (driver) {
    const expiresAt = Date.now() + Math.max(1000, ttlMs);
    await driver
      .runExclusive((db) => {
        db.prepare(
          `INSERT INTO codebase_reader_pins(reader_id, root_key, generation, pid, expires_at)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(readerId, rootKey, generation, process.pid, expiresAt);
      })
      .catch(() => undefined);
  }
  return { readerId, indexDir, rootKey, generation, released: false };
}

export async function releaseReaderPin(
  pin: ReaderPinHandle,
  driver?: SqliteDriver,
): Promise<void> {
  if (pin.released) return;
  pin.released = true;
  decrementLocalPin(pin.indexDir, pin.generation);
  if (driver) {
    await driver
      .runExclusive((db) => {
        db.prepare("DELETE FROM codebase_reader_pins WHERE reader_id = ?").run(pin.readerId);
      })
      .catch(() => undefined);
  }
}

export function getPinnedGenerations(
  indexDir: string,
  rootKey: string,
  driver?: SqliteDriver,
  nowMs = Date.now(),
): Set<number> {
  const pinned = new Set<number>();
  const local = inProcessPins.get(indexDir);
  if (local) {
    for (const [gen, count] of local) {
      if (count > 0) pinned.add(gen);
    }
  }
  if (driver) {
    try {
      const rows = driver.database
        .prepare("SELECT DISTINCT generation FROM codebase_reader_pins WHERE root_key = ? AND expires_at > ?")
        .all(rootKey, nowMs) as Array<{ generation: number }>;
      for (const r of rows) pinned.add(Number(r.generation));
    } catch {
      // Ignore if table not migrated on an isolated unit test driver
    }
  }
  return pinned;
}

/**
 * Deletes only unpinned generations strictly older than activeGeneration plus any lingering *.tmp.* files.
 * Safe and idempotent across mid-GC crashes.
 */
export async function collectGarbageGenerations(input: {
  baseDir: string;
  rootKey: string;
  activeGeneration: number;
  driver?: SqliteDriver;
  nowMs?: number;
}): Promise<{ deletedGenerations: number[]; retainedPinned: number[]; cleanedTempFiles: number }> {
  const deletedGenerations: number[] = [];
  const retainedPinned: number[] = [];
  let cleanedTempFiles = 0;

  if (!existsSync(input.baseDir)) {
    return { deletedGenerations, retainedPinned, cleanedTempFiles };
  }

  const now = input.nowMs ?? Date.now();
  if (input.driver) {
    await input.driver
      .runExclusive((db) => {
        db.prepare("DELETE FROM codebase_reader_pins WHERE expires_at <= ?").run(now);
      })
      .catch(() => undefined);
  }

  const pinned = getPinnedGenerations(input.baseDir, input.rootKey, input.driver, now);
  const entries = await readdir(input.baseDir, { withFileTypes: true }).catch(() => []);

  for (const entry of entries) {
    const full = join(input.baseDir, entry.name);
    if (entry.isFile() && entry.name.includes(".tmp.")) {
      await rm(full, { force: true }).catch(() => undefined);
      cleanedTempFiles += 1;
      continue;
    }
    if (!entry.isDirectory()) continue;
    const match = entry.name.match(/^gen_(\d+)$/);
    if (!match) continue;
    const gen = Number(match[1]);
    if (gen === input.activeGeneration) continue;

    if (gen < input.activeGeneration) {
      if (pinned.has(gen) || pinCountForGeneration(input.baseDir, gen) > 0) {
        retainedPinned.push(gen);
        continue;
      }
      await rm(full, { recursive: true, force: true }).catch(() => undefined);
      deletedGenerations.push(gen);
    } else if (gen > input.activeGeneration && !pinned.has(gen)) {
      // Orphaned unpublished future generation left by crash before Step 5 manifest flip
      await rm(full, { recursive: true, force: true }).catch(() => undefined);
      deletedGenerations.push(gen);
    }
  }

  return { deletedGenerations, retainedPinned, cleanedTempFiles };
}
