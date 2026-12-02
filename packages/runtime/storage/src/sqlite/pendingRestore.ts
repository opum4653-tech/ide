/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { copyFile, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

import { restoreStorageBackup } from "./restore";

const MARKER_SUFFIX = ".pending-restore.json";
const STAGED_SUFFIX = ".pending-restore.sqlite";

export interface StageStorageRestoreOptions {
  backupPath: string;
  databasePath: string;
  appVersion?: string;
}

export interface StageStorageRestoreResult {
   
  stagedPath: string;
  schemaVersion: number;
}

export async function stageStorageRestore(options: StageStorageRestoreOptions): Promise<StageStorageRestoreResult> {
  const directory = dirname(options.databasePath);
   
  const stagingTarget = join(directory, `.${randomUUID()}.stage.sqlite`);
  const validated = await restoreStorageBackup({
    backupPath: options.backupPath,
    destinationPath: stagingTarget,
    appVersion: options.appVersion,
  });
  const stagedPath = join(directory, `${basename(options.databasePath)}${STAGED_SUFFIX}`);
  await rm(stagedPath, { force: true });
  try {
    await copyFile(stagingTarget, stagedPath);
  } finally {
    await rm(stagingTarget, { force: true }).catch(() => undefined);
  }
  await writeFile(
    join(options.databasePath + MARKER_SUFFIX),
    `${JSON.stringify({ backupPath: options.backupPath, stagedPath, schemaVersion: validated.schemaVersion, stagedAt: new Date().toISOString() }, null, 2)}\n`,
    "utf8",
  );
  return { stagedPath, schemaVersion: validated.schemaVersion };
}

export interface ApplyPendingRestoreResult {
  restored: true;
  quarantined: string[];
  schemaVersion: number;
}

export async function applyPendingStorageRestore(databasePath: string): Promise<ApplyPendingRestoreResult | null> {
  const markerPath = `${databasePath}${MARKER_SUFFIX}`;
  let marker: { stagedPath?: string; schemaVersion?: number };
  try {
    marker = JSON.parse(await readFile(markerPath, "utf8"));
  } catch {
    return null;
  }
  const stagedPath = typeof marker.stagedPath === "string" ? marker.stagedPath : join(dirname(databasePath), `${basename(databasePath)}${STAGED_SUFFIX}`);
  try {
    await stat(stagedPath);
  } catch {
     
    await rm(markerPath, { force: true }).catch(() => undefined);
    return null;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const quarantined: string[] = [];
  for (const suffix of ["", "-wal", "-shm"] as const) {
    const source = `${databasePath}${suffix}`;
    try {
      await stat(source);
      const target = `${source}.pre-restore-${stamp}`;
      await rename(source, target);
      quarantined.push(target);
    } catch {
       
    }
  }
  await copyFile(stagedPath, databasePath);
  await rm(markerPath, { force: true }).catch(() => undefined);
  await rm(stagedPath, { force: true }).catch(() => undefined);
  for (const sidecar of [`${databasePath}-wal`, `${databasePath}-shm`]) {
    await rm(sidecar, { force: true }).catch(() => undefined);
  }
  return {
    restored: true,
    quarantined,
    schemaVersion: typeof marker.schemaVersion === "number" ? marker.schemaVersion : 0,
  };
}

export function applyPendingStorageRestoreSync(databasePath: string): ApplyPendingRestoreResult | null {
  const markerPath = `${databasePath}${MARKER_SUFFIX}`;
  let marker: { stagedPath?: string; schemaVersion?: number };
  try {
    marker = JSON.parse(readFileSync(markerPath, "utf8"));
  } catch {
    return null;
  }
  const stagedPath =
    typeof marker.stagedPath === "string"
      ? marker.stagedPath
      : join(dirname(databasePath), `${basename(databasePath)}${STAGED_SUFFIX}`);
  try {
    statSync(stagedPath);
  } catch {
    try { rmSync(markerPath, { force: true }); } catch {   }
    return null;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const quarantined: string[] = [];
  for (const suffix of ["", "-wal", "-shm"] as const) {
    const source = `${databasePath}${suffix}`;
    try {
      statSync(source);
      const target = `${source}.pre-restore-${stamp}`;
      renameSync(source, target);
      quarantined.push(target);
    } catch {
       
    }
  }
  copyFileSync(stagedPath, databasePath);
  try { rmSync(markerPath, { force: true }); } catch {   }
  try { rmSync(stagedPath, { force: true }); } catch {   }
  for (const sidecar of [`${databasePath}-wal`, `${databasePath}-shm`]) {
    try { rmSync(sidecar, { force: true }); } catch {   }
  }
  return {
    restored: true,
    quarantined,
    schemaVersion: typeof marker.schemaVersion === "number" ? marker.schemaVersion : 0,
  };
}

export async function createStorageBackup(databasePath: string, destination?: string): Promise<{ path: string; schemaVersion: number }> {
   
  if (!existsSync(databasePath)) throw new Error(`database not found: ${databasePath}`);
  const { SqliteDriver } = await import("./driver");
  const { dirname: dir } = await import("node:path");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const target = destination ?? join(dir(databasePath), "backups", `ninide-${stamp}.sqlite`);
  mkdirSync(dir(target), { recursive: true });
  const driver = new SqliteDriver({ filePath: databasePath });
  try {
    const result = await driver.backup(target);
    return { path: result.path, schemaVersion: result.schemaVersion };
  } finally {
    driver.close();
  }
}
