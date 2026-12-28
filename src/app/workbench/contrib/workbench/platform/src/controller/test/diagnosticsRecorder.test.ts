/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { installRendererDiagnosticWatchdogs } from "../diagnosticsRecorder";

describe("installRendererDiagnosticWatchdogs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("ignores occluded unfocused timer clamping and reports focused UI freezes cleanly", () => {
    vi.useFakeTimers();

    const events = new Map<string, Set<EventListener>>();
    const addEvt = (type: string, fn: EventListener) => {
      if (!events.has(type)) events.set(type, new Set());
      events.get(type)!.add(fn);
    };
    const delEvt = (type: string, fn: EventListener) => {
      events.get(type)?.delete(fn);
    };

    let focused = false;
    const fakeInvoke = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal("window", {
      addEventListener: addEvt,
      removeEventListener: delEvt,
      api: { apiVersion: 1, invoke: fakeInvoke },
      location: { hash: "" },
    });
    vi.stubGlobal("document", {
      visibilityState: "visible",
      hasFocus: () => focused,
      addEventListener: addEvt,
      removeEventListener: delEvt,
    });

    let fakeNow = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => fakeNow);

    const stop = installRendererDiagnosticWatchdogs(() => "sess-1");

    // 5000ms timer gap while unfocused/occluded -> ignored (threshold is 10s warn / 12s freeze)
    fakeNow = 6000;
    vi.advanceTimersByTime(500);
    expect(fakeInvoke).not.toHaveBeenCalled();

    // Gain focus -> baseline resets cleanly on focus event
    focused = true;
    events.get("focus")?.forEach((fn) => fn(new Event("focus")));
    fakeNow = 7000;
    vi.advanceTimersByTime(500);
    expect(fakeInvoke).not.toHaveBeenCalled();

    // Simulated 5000ms freeze while focused -> incident recorded immediately
    fakeNow = 12000;
    vi.advanceTimersByTime(500);
    expect(fakeInvoke).toHaveBeenCalledWith(
      "diagnostics:record",
      expect.objectContaining({
        entries: [
          expect.objectContaining({
            category: "freeze",
            incidentKind: "renderer.freeze",
            sessionId: "sess-1",
          }),
        ],
      }),
    );

    stop();
  });
});
