/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXE_SUFFIX = process.platform === "win32" ? ".exe" : "";

function pathExists(p: string | undefined): p is string {
  return !!p && existsSync(p);
}

export function resolveRepoRoot(start: string): string {
  let cur = start;
  for (let i = 0; i < 16; i += 1) {
     
    if (existsSync(join(cur, "crates/Cargo.toml"))) return cur;
     
    if (existsSync(join(cur, "Cargo.toml")) && existsSync(join(cur, "target"))) {
      return cur;
    }
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return start;
}

export function resolveHostBinary(env: NodeJS.ProcessEnv = process.env, repoRootOverride?: string): string {
  const override = env.PI_NINIDE_HOST_BIN;
  if (pathExists(override)) {
    return override;
  }

  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath ?? "";
  const packaged = join(resources, `bin/ninide-host-core${EXE_SUFFIX}`);
  if (pathExists(packaged)) {
    return packaged;
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = repoRootOverride ?? resolveRepoRoot(here);
  const candidates = [
    join(repoRoot, `crates/target/release/ninide-host-core${EXE_SUFFIX}`),
    join(repoRoot, `crates/target/debug/ninide-host-core${EXE_SUFFIX}`),
  ];
  for (const c of candidates) {
    if (pathExists(c)) return c;
  }

  throw new Error(
    "ninide-host-core binary not found. Set PI_NINIDE_HOST_BIN or run `cargo build --manifest-path crates/Cargo.toml --release -p ninide-host-core` from the repo root.",
  );
}
