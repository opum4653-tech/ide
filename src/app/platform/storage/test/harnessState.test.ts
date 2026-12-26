/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { HarnessCursorStore } from "../node/sqlite/harnessState";
import { closeStorage, openStorage } from "../node/sqlite/openStorage";

const tempDirs: string[] = [];

function makeTempDb(name = "harness.sqlite"): string {
  const dir = mkdtempSync(join(tmpdir(), "app-sqlite-"));
  tempDirs.push(dir);
  return join(dir, name);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("HarnessCursorStore & openStorage", () => {
  it("upserts only dirty cursors monotonically and passes quickCheck", async () => {
    const dbPath = makeTempDb();
    const store = new HarnessCursorStore(dbPath);
    try {
      await store.upsert({ "sess-a": 5, "sess-b": 12 });
      expect(await store.read()).toEqual({ "sess-a": 5, "sess-b": 12 });

      // Upserting one session preserves others and ignores lower seq regressions
      await store.upsert({ "sess-a": 2, "sess-c": 3 });
      expect(await store.read()).toEqual({ "sess-a": 5, "sess-b": 12, "sess-c": 3 });

      await store.upsert({ "sess-a": 9 });
      expect(await store.read()).toEqual({ "sess-a": 9, "sess-b": 12, "sess-c": 3 });
    } finally {
      await store.close();
    }

    const opened = await openStorage({ filePath: dbPath, appVersion: "test" });
    try {
      const quick = await opened.driver.quickCheck();
      expect(quick.ok).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });
});
