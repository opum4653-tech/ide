/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SessionEventLog } from "../../../node/sessions/sessionEventLog";

const tempDirs: string[] = [];

function makeTempFile(name = "events.jsonl"): string {
  const dir = mkdtempSync(join(tmpdir(), "app-evlog-"));
  tempDirs.push(dir);
  return join(dir, name);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("SessionEventLog", () => {
  it("strips partial and redundant outer message snapshots from streaming updates", async () => {
    const file = makeTempFile();
    const log = new SessionEventLog({ legacyPath: file, maxEntries: 500, maxFileBytes: 1024 * 1024 });

    log.append({
      sequence: 1,
      timestamp: new Date().toISOString(),
      type: "assistant/message_update",
      sessionId: "sess-1",
      payload: {
        message: { role: "assistant", content: "HUGE".repeat(4000) },
        assistantMessageEvent: {
          type: "text_delta",
          delta: "hello",
          partial: { content: [{ type: "text", text: "HUGE".repeat(4000) }] },
        },
      },
    });
    await log.flush();

    const raw = readFileSync(file, "utf8").trim();
    const saved = JSON.parse(raw) as {
      payload: { message?: unknown; assistantMessageEvent: { delta?: string; partial?: unknown } };
    };
    expect(saved.payload.message).toBeUndefined();
    expect(saved.payload.assistantMessageEvent.partial).toBeUndefined();
    expect(saved.payload.assistantMessageEvent.delta).toBe("hello");
  });

  it("rotates in linear O(N) time and bounds load() tail reads cleanly", async () => {
    const file = makeTempFile();
    const log = new SessionEventLog({ legacyPath: file, maxEntries: 300, maxFileBytes: 16 * 1024 });

    const start = performance.now();
    for (let i = 1; i <= 400; i += 1) {
      log.append({
        sequence: i,
        timestamp: new Date().toISOString(),
        type: "assistant/delta",
        sessionId: "sess-rot",
        payload: { delta: `chunk-${i}-` + "x".repeat(80) },
      });
    }
    await log.flush();
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(2000);
    expect(log.fileSize()).toBeLessThanOrEqual(16 * 1024);

    const reader = new SessionEventLog({ legacyPath: file, maxEntries: 300, maxFileBytes: 16 * 1024 });
    const loaded = await reader.load();
    expect(loaded.length).toBeGreaterThan(0);
    expect(loaded[loaded.length - 1]!.sequence).toBe(400);
  });

  it("recovers cleanly when tail contains truncated leading JSON line", async () => {
    const file = makeTempFile();
    writeFileSync(
      file,
      `{"broken":true\n${JSON.stringify({ sequence: 99, timestamp: "2026-01-01T00:00:00Z", type: "turn/end", payload: {} })}\n`,
      "utf8",
    );
    const log = new SessionEventLog({ legacyPath: file, maxEntries: 50 });
    const records = await log.load();
    expect(records.map((r) => r.sequence)).toEqual([99]);
  });
});
