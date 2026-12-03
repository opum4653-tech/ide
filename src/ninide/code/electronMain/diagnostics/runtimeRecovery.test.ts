/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compactEventLogFile, sanitizeRuntimeStateOnBoot } from "./runtimeRecovery";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("runtimeRecovery", () => {
  it("compacts oversized >6 MB ninide-events.jsonl and strips bulky partial blobs", () => {
    const dir = makeTempDir("ninide-recovery-");
    const eventsPath = join(dir, "ninide-events.jsonl");

    const hugePartialText = "X".repeat(32_000);
    const lines: string[] = [];
    for (let i = 1; i <= 220; i += 1) {
      lines.push(
        JSON.stringify({
          type: "assistant/message_update",
          sequence: i,
          sessionId: "sess-1",
          timestamp: Date.now(),
          payload: {
            message: { role: "assistant", content: hugePartialText },
            assistantMessageEvent: {
              type: "text_delta",
              delta: `token-${i}`,
              partial: { content: [{ type: "text", text: hugePartialText }] },
            },
          },
        }),
      );
    }
    writeFileSync(eventsPath, `${lines.join("\n")}\n`, "utf8");
    const sizeBefore = statSync(eventsPath).size;
    expect(sizeBefore).toBeGreaterThan(6 * 1024 * 1024);

    const started = performance.now();
    const res = compactEventLogFile(eventsPath, false);
    const elapsedMs = performance.now() - started;

    expect(res.compacted).toBe(true);
    expect(res.afterBytes).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(elapsedMs).toBeLessThan(1_000);

    const compactedLines = readFileSync(eventsPath, "utf8").trim().split(/\r?\n/);
    expect(compactedLines.length).toBeGreaterThan(0);
    const last = JSON.parse(compactedLines[compactedLines.length - 1]!) as {
      sequence: number;
      payload: { message?: unknown; assistantMessageEvent: { delta?: string; partial?: unknown } };
    };
    expect(last.sequence).toBe(220);
    expect(last.payload.message).toBeUndefined();
    expect(last.payload.assistantMessageEvent.partial).toBeUndefined();
    expect(last.payload.assistantMessageEvent.delta).toBe("token-220");
  });

  it("prunes stale perf-trace and incident files on boot while respecting retention limits", () => {
    const userDataDir = makeTempDir("ninide-userdata-");
    const agentDir = makeTempDir("ninide-agent-");
    const traceDir = join(userDataDir, "perf-trace");
    const incidentDir = join(userDataDir, "logs", "incidents");
    mkdirSync(traceDir, { recursive: true });
    mkdirSync(incidentDir, { recursive: true });

    for (let i = 1; i <= 20; i += 1) {
      writeFileSync(join(traceDir, `perf-trace-${i}.jsonl`), "{}\n", "utf8");
    }
    for (let i = 1; i <= 30; i += 1) {
      writeFileSync(join(incidentDir, `incident-${i}.json`), "{}", "utf8");
    }

    const report = sanitizeRuntimeStateOnBoot(userDataDir, agentDir);
    expect(report.staleTracesPruned).toBe(5);
    expect(report.staleIncidentsPruned).toBe(5);
    expect(readdirSync(traceDir)).toHaveLength(15);
    expect(readdirSync(incidentDir)).toHaveLength(25);
  });
});
