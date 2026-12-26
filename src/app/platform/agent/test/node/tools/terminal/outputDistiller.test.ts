/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildNonInteractiveProcessEnv,
  detectInteractivePromptStall,
  distillTerminalOutput,
  NON_INTERACTIVE_ENV,
  stripAnsi,
} from "../../../../common/tools/terminal/output/outputDistiller";
import { disposeAllManagedTerminals, killManagedTerminal, spawnManagedTerminal } from "../../../../node/tools/terminal/pty/ptyStore";

const tempDirs: string[] = [];

afterEach(() => {
  disposeAllManagedTerminals();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P2.7 Terminal Intelligence & Output Distillation", () => {
  it("injects non-interactive environment defaults preventing git/pager hangs", () => {
    const env = buildNonInteractiveProcessEnv({ CUSTOM_FLAG: "yes" });
    expect(env.CI).toBe("1");
    expect(env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(env.GIT_PAGER).toBe("cat");
    expect(env.PAGER).toBe("cat");
    expect(env.CUSTOM_FLAG).toBe("yes");
    expect(NON_INTERACTIVE_ENV.NO_COLOR).toBe("1");
  });

  it("strips ANSI colors/spinners and detects [y/N], password, and pager stalls", () => {
    const rawAnsi = "\x1b[31mError:\x1b[0m build failed\ncompiling 10%\rcompiling 100%\n";
    expect(stripAnsi(rawAnsi)).toBe("Error: build failed\ncompiling 100%\n");

    expect(detectInteractivePromptStall("\x1b[33mProceed with migration? [y/N]\x1b[0m")).toMatchObject({
      stalled: true,
      promptKind: "confirmation",
    });
    expect(detectInteractivePromptStall("Password for 'https://github.com': ")).toMatchObject({
      stalled: true,
      promptKind: "credentials",
    });
    expect(detectInteractivePromptStall("--More--")).toMatchObject({
      stalled: true,
      promptKind: "pager",
    });
    expect(detectInteractivePromptStall("All 42 tests passed.\n")).toEqual({ stalled: false });
  });

  it("collapses repetitive log noise while preserving head, compiler/test errors, and tail", () => {
    const noisy = [
      "Starting build pipeline...",
      ...Array.from({ length: 120 }, (_, idx) => `compiling module ${idx}... ok`),
      "src/api.ts(44,12): error TS2345: Type 'string' is not assignable to type 'number'.",
      "AssertionError: expected 200 to be 404",
      ...Array.from({ length: 80 }, (_, idx) => `post step ${idx}... ok`),
      "Build finished with 2 errors.",
    ].join("\n");

    const distilled = distillTerminalOutput(noisy, { maxChars: 2400 });
    expect(distilled).toContain("Starting build pipeline...");
    expect(distilled).toContain("error TS2345");
    expect(distilled).toContain("AssertionError");
    expect(distilled).toContain("Build finished with 2 errors.");
    expect(distilled).toContain("non-error log lines collapsed");
    expect(distilled.length).toBeLessThanOrEqual(2400);
  });

  it("kills managed process cleanly via ptyStore", () => {
    const cwd = mkdtempSync(join(tmpdir(), "app-pty-"));
    tempDirs.push(cwd);
    mkdirSync(cwd, { recursive: true });
    const entry = spawnManagedTerminal({
      cwd,
      shell: process.execPath,
      args: ["-e", "setTimeout(() => {}, 10000)"],
      usePty: false,
    });
    expect(entry.pid).toBeTypeOf("number");
    expect(killManagedTerminal(entry.id)).toBe(true);
  });
});
