/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir } from "node:fs/promises";
import { mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DEFAULT_MIGRATIONS, DowngradeBlockedError, MigrationRunner } from "./migration";
import { SqliteDriver, type JournalMode } from "./driver";

export interface OpenStorageOptions {
  filePath: string;
  busyTimeoutMs?: number;
  foreignKeys?: boolean;
  journalMode?: JournalMode;
  appVersion?: string;
  /**
   * Run a full-database `PRAGMA quick_check(1)` during open.
   * Disabled by default (matching VS Code's SQLite storage service) because
   * linear B-tree scans synchronously block the Node/Electron thread on large DBs.
   */
  verifyIntegrityOnOpen?: boolean;

  onCorruptIsolated?: (quarantined: { db: string | null; sidecars: string[] }) => void;
}

export interface OpenStorageResult {
  driver: SqliteDriver;
  migration: Awaited<ReturnType<MigrationRunner["run"]>>;
}

export interface OpenStorageSyncResult {
  driver: SqliteDriver;
  migration: ReturnType<MigrationRunner["runSync"]>;
}

export async function closeStorage(
  storage: Promise<OpenStorageResult> | OpenStorageResult | undefined,
): Promise<void> {
  if (!storage) return;
  const result = await storage;
  try {
    await result.driver.flush();
  } finally {
    result.driver.close();
  }
}

function quarantineCorruptDatabase(filePath: string): { db: string | null; sidecars: string[] } {
  if (filePath === ":memory:") return { db: null, sidecars: [] };
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const moved: string[] = [];
  for (const suffix of ["", "-wal", "-shm"] as const) {
    const source = `${filePath}${suffix}`;
    const target = `${filePath}${suffix}.corrupt-${stamp}`;
    try {
      renameSync(source, target);
      moved.push(target);
    } catch {
       
    }
  }
  return { db: moved[0] ?? null, sidecars: moved.slice(1) };
}

function isCorruptionError(error: unknown): boolean {
  const rec = error as { code?: unknown; errstr?: unknown } | null;
  const text = `${String(rec?.code ?? "")} ${String(rec?.errstr ?? "")} ${error instanceof Error ? error.message : String(error)}`;
  return /SQLITE_CORRUPT|SQLITE_NOTADB|file is not a database|database disk image is malformed|SQLite integrity check failed/i.test(text);
}

const MAX_ATTEMPTS = 2;

export async function openStorage(options: OpenStorageOptions): Promise<OpenStorageResult> {
  if (options.filePath !== ":memory:") await mkdir(dirname(options.filePath), { recursive: true });
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let driver: SqliteDriver | undefined;
    try {
      driver = new SqliteDriver(options);
      const migration = await new MigrationRunner({
        steps: DEFAULT_MIGRATIONS,
        appVersion: options.appVersion ?? "app-storage",
      }).run(driver);
      if (options.verifyIntegrityOnOpen) {
        const quick = await driver.quickCheck();
        if (!quick.ok) {
          const integrity = await driver.integrityCheck();
          if (!integrity.ok) throw new Error(`SQLite integrity check failed: ${integrity.detail ?? integrity.foreignKeys ?? "unknown"}`);
        }
      }
      return { driver, migration };
    } catch (error) {
      driver?.close();

      if (error instanceof DowngradeBlockedError || !isCorruptionError(error)) throw error;
      lastError = error;
       
      if (attempt < MAX_ATTEMPTS) {
        const quarantined = quarantineCorruptDatabase(options.filePath);
        if (quarantined.db === null && quarantined.sidecars.length === 0) break;
        options.onCorruptIsolated?.(quarantined);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export function openStorageSync(options: OpenStorageOptions): OpenStorageSyncResult {
  if (options.filePath !== ":memory:") mkdirSync(dirname(options.filePath), { recursive: true });
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let driver: SqliteDriver | undefined;
    try {
      driver = new SqliteDriver(options);
      const migration = new MigrationRunner({
        steps: DEFAULT_MIGRATIONS,
        appVersion: options.appVersion ?? "app-storage",
      }).runSync(driver);
      if (options.verifyIntegrityOnOpen) {
        const quick = driver.quickCheckSync();
        if (!quick.ok) {
          const integrity = driver.integrityCheckSync();
          if (!integrity.ok) throw new Error(`SQLite integrity check failed: ${integrity.detail ?? integrity.foreignKeys ?? "unknown"}`);
        }
      }
      return { driver, migration };
    } catch (error) {
      driver?.close();
      if (error instanceof DowngradeBlockedError || !isCorruptionError(error)) throw error;
      lastError = error;
      if (attempt < MAX_ATTEMPTS) {
        const quarantined = quarantineCorruptDatabase(options.filePath);
        if (quarantined.db === null && quarantined.sidecars.length === 0) break;
        options.onCorruptIsolated?.(quarantined);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
