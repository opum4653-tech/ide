/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, expect, vi } from "vitest";
import { isRecoverableMainError, runSessionTurnSafe } from "../../../node/agent/sessionCrashGuard";

describe("sessionCrashGuard", () => {
  it("classifies recoverable network/stream errors without crashing", () => {
    expect(isRecoverableMainError(Object.assign(new Error("reset"), { code: "ECONNRESET" }))).toBe(true);
    expect(isRecoverableMainError(Object.assign(new Error("aborted"), { name: "AbortError" }))).toBe(true);
    expect(isRecoverableMainError(new Error("socket hang up"))).toBe(true);
    expect(isRecoverableMainError(new TypeError("Cannot read properties of null"))).toBe(false);
  });

  it("contains unexpected session turn errors and emits scoped pi://turn-error", async () => {
    const emit = vi.fn();
    const res = await runSessionTurnSafe("sess-crash-1", emit, async () => {
      throw new Error("boom inside tool");
    });
    expect(res).toBeUndefined();
    expect(emit).toHaveBeenCalledWith("pi://turn-error", {
      sessionId: "sess-crash-1",
      kind: "session-crash-contained",
      message: "boom inside tool",
    });
  });
});
