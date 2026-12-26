/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { createNinsorEventReplayCoordinator } from "../ninsorAgentEventReplay";

describe("createNinsorEventReplayCoordinator out-of-order parallel session delivery", () => {
  it("delivers an out-of-order live event (e.g. pi://complete on IPC) even after a higher-sequence event (e.g. MessagePort update) arrived first", () => {
    const coordinator = createNinsorEventReplayCoordinator(0);
    const delivered: string[] = [];

    // Session B pi://update arrives over MessagePort with global sequence 12
    coordinator.acceptLive({ sequence: 12, sessionId: "sess-b" }, () => delivered.push("12:sess-b:update"));
    // Session A pi://complete arrives slightly later over webContents.send with global sequence 11
    coordinator.acceptLive({ sequence: 11, sessionId: "sess-a" }, () => delivered.push("11:sess-a:complete"));
    // Duplicate of 11 or 12 must still be suppressed
    coordinator.acceptLive({ sequence: 11, sessionId: "sess-a" }, () => delivered.push("dup-11"));
    coordinator.acceptLive({ sequence: 12, sessionId: "sess-b" }, () => delivered.push("dup-12"));

    expect(delivered).toEqual(["12:sess-b:update", "11:sess-a:complete"]);
    expect(coordinator.cursor()).toBe(12);
  });

  it("deduplicates already-delivered live events when replay merges missed events (both finish and fail paths)", () => {
    const coordinator = createNinsorEventReplayCoordinator(0);
    const delivered: number[] = [];

    coordinator.acceptLive({ sequence: 1 }, () => delivered.push(1));
    coordinator.acceptLive({ sequence: 3 }, () => delivered.push(3));

    coordinator.begin();
    coordinator.acceptLive({ sequence: 5 }, () => delivered.push(5));
    coordinator.finish([
      { sequence: 1, dispatch: () => delivered.push(1) },
      { sequence: 2, dispatch: () => delivered.push(2) },
      { sequence: 3, dispatch: () => delivered.push(3) },
      { sequence: 4, dispatch: () => delivered.push(4) },
    ]);

    expect(delivered).toEqual([1, 3, 2, 4, 5]);

    coordinator.begin();
    coordinator.acceptLive({ sequence: 6 }, () => delivered.push(6));
    coordinator.fail();
    expect(delivered).toEqual([1, 3, 2, 4, 5, 6]);
  });

  it("enforces bounded cleanup at MAX_DELIVERED_SEQUENCE_WINDOW (4096) without dropping recent or new sequences", () => {
    const coordinator = createNinsorEventReplayCoordinator(0);
    const delivered: number[] = [];

    // Exceed MAX_DELIVERED_SEQUENCE_WINDOW = 4096 (prunes oldest 2049 sequences once 4097th arrives)
    for (let seq = 1; seq <= 4150; seq++) {
      coordinator.acceptLive({ sequence: seq }, () => delivered.push(seq));
    }
    expect(delivered).toHaveLength(4150);
    expect(coordinator.cursor()).toBe(4150);

    // Sequences below prunedFloor (<= 2049) are stale and ignored
    const countBefore = delivered.length;
    coordinator.acceptLive({ sequence: 100 }, () => delivered.push(100));
    coordinator.acceptLive({ sequence: 2049 }, () => delivered.push(2049));
    // Retained recent sequence is still deduplicated
    coordinator.acceptLive({ sequence: 4100 }, () => delivered.push(4100));
    expect(delivered.length).toBe(countBefore);

    // Next fresh sequence continues cleanly
    coordinator.acceptLive({ sequence: 4151 }, () => delivered.push(4151));
    expect(delivered[delivered.length - 1]).toBe(4151);
  });
});
