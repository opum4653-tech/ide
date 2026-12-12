// @vitest-environment node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { _resetForTests, getCrashpadDir, startCrashpad } from "../crashpad";

const tempDirs: string[] = [];

afterEach(() => {
  _resetForTests();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("crashpad runtime initialization", () => {
  it("initializes crashpad directory cleanly and forwards start options", () => {
    const dataDir = mkdtempSync(join(tmpdir(), "nin-crashpad-"));
    tempDirs.push(dataDir);
    const startSpy = vi.fn();
    const res = startCrashpad({
      dataDir,
      crashReport: {
        start: startSpy,
        getLastCrashReport: () => null,
        getUploadedReports: () => [],
      },
    });
    expect(res.crashpadDir).toBe(join(dataDir, "crash-dumps"));
    expect(getCrashpadDir()).toBe(res.crashpadDir);
    expect(startSpy).toHaveBeenCalledWith({
      uploadToServer: false,
      crashpadDir: res.crashpadDir,
    });
  });
});
