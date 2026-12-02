/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";
import {
  getAgentActivitySnapshot,
  recordAgentActivity,
  writeTerminalDiagnostic,
} from "./stallWatchdog";

describe("stallWatchdog terminal diagnostics", () => {
  it("tracks active agent breadcrumbs and writes formatted stderr diagnostics", () => {
    recordAgentActivity({
      sessionId: "s-diag",
      eventType: "tool_execution_start",
      activeTool: "bash",
    });
    const snap = getAgentActivitySnapshot();
    expect(snap.sessionId).toBe("s-diag");
    expect(snap.lastEventType).toBe("tool_execution_start");
    expect(snap.activeTool).toBe("bash");

    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      writeTerminalDiagnostic("ninide-freeze", "UI blocked 5200ms");
      expect(spy).toHaveBeenCalledTimes(1);
      const written = String(spy.mock.calls[0]?.[0] ?? "");
      expect(written).toContain("[ninide-freeze]");
      expect(written).toContain("UI blocked 5200ms");
      expect(written).toContain("session=s-diag");
      expect(written).toContain("tool=bash");
    } finally {
      spy.mockRestore();
    }
  });
});
