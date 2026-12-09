/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { product } from "@app/product";

const POINTER_FILE_NAME = "data-dir.json";
 
const POINTER_DIR_NAME = product.nameShort;

let defaultUserDataPath = "";
let overridePath: string | null = null;

export function captureDefaultUserDataPath(): string {
  if (!defaultUserDataPath) defaultUserDataPath = app.getPath("userData");
  return defaultUserDataPath;
}

export function getDefaultUserDataPath(): string {
  return defaultUserDataPath || app.getPath("userData");
}

export function pointerFilePath(): string | null {
  const base = defaultUserDataPath;
  if (!base) return null;
  return join(dirname(base), POINTER_DIR_NAME, POINTER_FILE_NAME);
}

function isWritableDir(dir: string): boolean {
  try {
    if (!statSync(dir).isDirectory()) return false;
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function readDataDirOverride(): string | null {
  const file = pointerFilePath();
  if (!file) return null;
  try {
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { path?: unknown };
    const dir = typeof parsed?.path === "string" ? parsed.path.trim() : "";
    if (!dir || !isAbsolute(dir)) return null;
    return resolve(dir);
  } catch {
    return null;
  }
}

export function applyDataDirOverride(): string | null {
  const dir = readDataDirOverride();
  if (!dir) return null;
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    return null;
  }
  if (!isWritableDir(dir)) return null;
  app.setPath("userData", dir);
  overridePath = dir;
  return dir;
}

export interface DataDirDescription {
   
  path: string;
   
  defaultPath: string;
   
  override: string | null;
   
  isOverridden: boolean;
}

export function describeDataDir(): DataDirDescription {
  const current = app.getPath("userData");
  return {
    path: current,
    defaultPath: getDefaultUserDataPath(),
    override: overridePath,
    isOverridden: Boolean(overridePath) && current !== getDefaultUserDataPath(),
  };
}

export function setDataDir(rawDir: string): { ok: true; path: string; requiresRestart: boolean } {
  const dir = typeof rawDir === "string" ? rawDir.trim() : "";
  if (!dir) throw new Error("Data directory cannot be empty");
  if (!isAbsolute(dir)) throw new Error("Data directory must be an absolute path");
  const target = resolve(dir);

  const current = app.getPath("userData");
  const fallback = getDefaultUserDataPath();
  if (target === current) {
    return { ok: true, path: target, requiresRestart: false };
  }
  if (target === fallback) {
     
    resetDataDir();
    return { ok: true, path: target, requiresRestart: true };
  }

  try {
    mkdirSync(target, { recursive: true });
  } catch (cause) {
    throw new Error(`Failed to create directory: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (!isWritableDir(target)) throw new Error("Directory is not writable; choose another location");

  const file = pointerFilePath();
  if (!file) throw new Error("Unable to locate data directory pointer file");
  mkdirSync(dirname(file), { recursive: true });

  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ path: target }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, file);
  return { ok: true, path: target, requiresRestart: true };
}

export function resetDataDir(): { ok: true; requiresRestart: boolean } {
  const file = pointerFilePath();
  if (file && existsSync(file)) {
    try {
      rmSync(file);
    } catch {
       
    }
  }
  return { ok: true, requiresRestart: true };
}
