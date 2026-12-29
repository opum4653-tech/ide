/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, expect } from "vitest";
import { withFileWriteLock, withMultiFileWriteLocks } from "../../../../node/tools/fs/workspace/fileWriteQueue";

describe("fileWriteQueue", () => {
  it("runs writes to distinct files in parallel while serializing same-file writes", async () => {
    const events: string[] = [];
    let releaseSame1!: () => void;
    const same1Gate = new Promise<void>((resolve) => {
      releaseSame1 = resolve;
    });
    let same1Entered!: () => void;
    const same1Started = new Promise<void>((resolve) => {
      same1Entered = resolve;
    });

    const p1 = withFileWriteLock("src/same.ts", async () => {
      events.push("same-1:start");
      same1Entered();
      await same1Gate;
      events.push("same-1:end");
      return 1;
    });

    await same1Started;

    const p2 = withFileWriteLock("src/same.ts", async () => {
      events.push("same-2:start");
      events.push("same-2:end");
      return 2;
    });

    const pOther = withFileWriteLock("src/other.ts", async () => {
      events.push("other:start");
      events.push("other:end");
      return 3;
    });

    expect(await pOther).toBe(3);
    releaseSame1();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect([r1, r2, 3]).toEqual([1, 2, 3]);

    // same-2 must not start until same-1 finishes
    expect(events.indexOf("same-1:end")).toBeLessThan(events.indexOf("same-2:start"));
    // other.ts must finish before same-1 releases
    expect(events.indexOf("other:end")).toBeLessThan(events.indexOf("same-1:end"));
  });

  it("acquires multi-file locks in deadlock-free sorted order", async () => {
    const order: string[] = [];
    const [a, b] = await Promise.all([
      withMultiFileWriteLocks(["b.ts", "a.ts"], async () => {
        order.push("op1");
        return "ok1";
      }),
      withMultiFileWriteLocks(["a.ts", "b.ts"], async () => {
        order.push("op2");
        return "ok2";
      }),
    ]);
    expect(a).toBe("ok1");
    expect(b).toBe("ok2");
    expect(order).toHaveLength(2);
  });
});
