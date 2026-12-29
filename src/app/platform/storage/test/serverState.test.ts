/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SqliteDriver } from "../node/sqlite/driver";
import { HarnessCursorStore } from "../node/sqlite/serverState";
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

  it("supports opt-in verifyIntegrityOnOpen and quarantines genuine corrupt files", async () => {
    const dbPath = makeTempDb("corrupt.sqlite");
    writeFileSync(dbPath, "not a sqlite database at all");
    const quarantined: string[] = [];
    const opened = await openStorage({
      filePath: dbPath,
      appVersion: "test",
      verifyIntegrityOnOpen: true,
      onCorruptIsolated: (info) => {
        if (info.db) quarantined.push(info.db);
      },
    });
    try {
      expect(quarantined.length).toBe(1);
      expect(opened.driver.quickCheckSync().ok).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });

  it("skips full-DB quick_check by default during openStorage", async () => {
    const dbPath = makeTempDb("fast.sqlite");
    const spy = vi.spyOn(SqliteDriver.prototype, "quickCheck");
    const opened = await openStorage({ filePath: dbPath, appVersion: "test" });
    try {
      expect(spy).not.toHaveBeenCalled();
      expect(opened.driver.quickCheckSync().ok).toBe(true);
    } finally {
      spy.mockRestore();
      await closeStorage(opened);
    }
  });

  it("does not quarantine database on non-corruption errors like SQLITE_BUSY", async () => {
    const dbPath = makeTempDb("busy.sqlite");
    const init = await openStorage({ filePath: dbPath, appVersion: "test" });
    await closeStorage(init);
    const quarantined: string[] = [];
    const spy = vi.spyOn(SqliteDriver.prototype, "enqueue").mockRejectedValueOnce(
      Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" }),
    );
    try {
      await expect(
        openStorage({
          filePath: dbPath,
          appVersion: "test",
          onCorruptIsolated: (info) => {
            if (info.db) quarantined.push(info.db);
          },
        }),
      ).rejects.toThrow("database is locked");
      expect(quarantined).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
});
