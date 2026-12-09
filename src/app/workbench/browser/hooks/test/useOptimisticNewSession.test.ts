/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useOptimisticNewSession } from "../useOptimisticNewSession";

describe("useOptimisticNewSession multi-pane isolation", () => {
  it("creates independent backend sessions for concurrent split panes while coalescing duplicate clicks in the same pane", async () => {
    let seq = 1;
    const deferred: Array<{ id: string; resolve: (v: string) => void }> = [];
    const factory = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          deferred.push({ id: `real-sess-${seq++}`, resolve });
        }),
    );

    const { result } = renderHook(() => useOptimisticNewSession(factory));

    let p1First!: ReturnType<typeof result.current.ensureNewSession>;
    let p1Dup!: ReturnType<typeof result.current.ensureNewSession>;
    let p2First!: ReturnType<typeof result.current.ensureNewSession>;

    act(() => {
      p1First = result.current.ensureNewSession("/repo", undefined, "pane-1");
      p1Dup = result.current.ensureNewSession("/repo", undefined, "pane-1");
      p2First = result.current.ensureNewSession("/repo", undefined, "pane-2");
    });

    // 2 factory calls: pane-1 coalesced duplicate, pane-2 created independently
    expect(factory).toHaveBeenCalledTimes(2);
    expect(deferred).toHaveLength(2);

    deferred[0]!.resolve(deferred[0]!.id);
    deferred[1]!.resolve(deferred[1]!.id);

    const [id1, id1Dup, id2] = await Promise.all([p1First.promise, p1Dup.promise, p2First.promise]);
    expect(id1).toBe("real-sess-1");
    expect(id1Dup).toBe("real-sess-1");
    expect(id2).toBe("real-sess-2");
  });
});
