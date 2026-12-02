/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveHostBinary, resolveRepoRoot } from "./resolveBinary.ts";

const EXE = process.platform === "win32" ? ".exe" : "";
const temps: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) {
    const dir = temps.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("resolveRepoRoot", () => {
  it("finds the nearest crates/Cargo.toml ancestor", () => {
    const root = makeTempDir("ninide-repo-");
    mkdirSync(join(root, "crates"), { recursive: true });
    writeFileSync(join(root, "crates", "Cargo.toml"), "[workspace]\n");
    const nested = join(root, "packages", "runtime", "hostRuntime", "src");
    mkdirSync(nested, { recursive: true });
    expect(resolveRepoRoot(nested)).toBe(root);
  });
});

describe("resolveHostBinary", () => {
  it("prefers PI_NINIDE_HOST_BIN when the path exists", () => {
    const root = makeTempDir("ninide-bin-");
    const override = join(root, `custom-host${EXE}`);
    writeFileSync(override, "x");
    expect(resolveHostBinary({ PI_NINIDE_HOST_BIN: override }, root)).toBe(override);
  });

  it("resolves the release binary under crates/target when present", () => {
    const root = makeTempDir("ninide-release-");
    mkdirSync(join(root, "crates", "target", "release"), { recursive: true });
    writeFileSync(join(root, "crates", "Cargo.toml"), "[workspace]\n");
    const release = join(root, "crates", "target", "release", `ninide-host-core${EXE}`);
    writeFileSync(release, "x");
    expect(resolveHostBinary({}, root)).toBe(release);
  });

  it("falls back to the debug binary when release is missing", () => {
    const root = makeTempDir("ninide-debug-");
    mkdirSync(join(root, "crates", "target", "debug"), { recursive: true });
    writeFileSync(join(root, "crates", "Cargo.toml"), "[workspace]\n");
    const debug = join(root, "crates", "target", "debug", `ninide-host-core${EXE}`);
    writeFileSync(debug, "x");
    expect(resolveHostBinary({}, root)).toBe(debug);
  });

  it("throws a clear error when no binary can be found", () => {
    const root = makeTempDir("ninide-missing-");
    mkdirSync(join(root, "crates"), { recursive: true });
    writeFileSync(join(root, "crates", "Cargo.toml"), "[workspace]\n");
    expect(() => resolveHostBinary({ PI_NINIDE_HOST_BIN: "" }, root)).toThrow(
      /ninide-host-core binary not found/i,
    );
  });
});
