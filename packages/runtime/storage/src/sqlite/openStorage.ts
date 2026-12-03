/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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

const MAX_ATTEMPTS = 2;

export async function openStorage(options: OpenStorageOptions): Promise<OpenStorageResult> {
  if (options.filePath !== ":memory:") await mkdir(dirname(options.filePath), { recursive: true });
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const driver = new SqliteDriver(options);
    try {
      const migration = await new MigrationRunner({
        steps: DEFAULT_MIGRATIONS,
        appVersion: options.appVersion ?? "ninide-storage",
      }).run(driver);
      const quick = await driver.quickCheck();
      if (!quick.ok) {
        const integrity = await driver.integrityCheck();
        if (!integrity.ok) throw new Error(`SQLite integrity check failed: ${integrity.detail ?? integrity.foreignKeys ?? "unknown"}`);
      }
      return { driver, migration };
    } catch (error) {
      driver.close();

      if (error instanceof DowngradeBlockedError) throw error;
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
    const driver = new SqliteDriver(options);
    try {
      const migration = new MigrationRunner({
        steps: DEFAULT_MIGRATIONS,
        appVersion: options.appVersion ?? "ninide-storage",
      }).runSync(driver);
      const quick = driver.quickCheckSync();
      if (!quick.ok) {
        const integrity = driver.integrityCheckSync();
        if (!integrity.ok) throw new Error(`SQLite integrity check failed: ${integrity.detail ?? integrity.foreignKeys ?? "unknown"}`);
      }
      return { driver, migration };
    } catch (error) {
      driver.close();
      if (error instanceof DowngradeBlockedError) throw error;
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
