/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SqliteDriver } from "./driver";
import { closeStorage, openStorage, type OpenStorageResult } from "./openStorage";

export class HarnessCursorStore {
  private storage?: Promise<OpenStorageResult>;

  constructor(private readonly databasePath: string) { }

  private async driver(): Promise<SqliteDriver> {
    return (await (this.storage ??= openStorage({ filePath: this.databasePath, appVersion: "ninide-harness-state" }))).driver;
  }

  async read(): Promise<Record<string, number>> {
    const driver = await this.driver();
    const rows = driver.database.prepare(
      "SELECT session_id, last_seq FROM harness_session_cursors ORDER BY session_id",
    ).all() as unknown as Array<{ session_id: string; last_seq: number }>;
    return Object.fromEntries(rows.map((row) => [row.session_id, row.last_seq]));
  }

  /**
   * Incrementally upserts only changed session cursor entries inside a single transaction,
   * avoiding full-table DELETE/re-INSERT churn during active streaming.
   */
  async upsert(cursors: Record<string, number>): Promise<void> {
    const entries = Object.entries(cursors);
    if (entries.length === 0) return;
    const driver = await this.driver();
    await driver.runExclusive((database) => {
      const statement = database.prepare(`
        INSERT INTO harness_session_cursors(session_id, last_seq, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          last_seq = CASE WHEN excluded.last_seq > harness_session_cursors.last_seq THEN excluded.last_seq ELSE harness_session_cursors.last_seq END,
          updated_at = excluded.updated_at
      `);
      const now = new Date().toISOString();
      for (const [sessionId, lastSeq] of entries) {
        statement.run(sessionId, lastSeq, now);
      }
    });
  }

  async replace(cursors: Record<string, number>): Promise<Record<string, number>> {
    const driver = await this.driver();
    await driver.runExclusive((database) => {
      database.prepare("DELETE FROM harness_session_cursors").run();
      const statement = database.prepare(`
        INSERT INTO harness_session_cursors(session_id, last_seq, updated_at)
        VALUES (?, ?, ?)
      `);
      const now = new Date().toISOString();
      for (const [sessionId, lastSeq] of Object.entries(cursors)) statement.run(sessionId, lastSeq, now);
    });
    return this.read();
  }

  async close(): Promise<void> {
    const storage = this.storage;
    this.storage = undefined;
    if (!storage) return;
    await closeStorage(storage);
  }
}
