/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, expect, beforeEach } from "vitest";
import {
  acquireProjectFileLocks,
  releaseProjectFileLocks,
  recordPeerFileEdit,
  formatPeerActivityBlock,
  __resetProjectBlackboardForTest,
} from "../../../node/context/projectBlackboard";

describe("projectBlackboard", () => {
  beforeEach(() => {
    __resetProjectBlackboardForTest();
  });

  it("prevents concurrent writes by different sessions on the same file", () => {
    const cwd = process.cwd();
    const lock1 = acquireProjectFileLocks(cwd, "sess-1", ["src/app.ts"], "edit");
    expect(lock1.ok).toBe(true);

    const lock2 = acquireProjectFileLocks(cwd, "sess-2", ["src/app.ts"], "write");
    expect(lock2.ok).toBe(false);
    if (!lock2.ok) {
      expect(lock2.conflicts[0]?.holderSessionId).toBe("sess-1");
    }

    releaseProjectFileLocks(cwd, "sess-1", ["src/app.ts"]);
    const lock3 = acquireProjectFileLocks(cwd, "sess-2", ["src/app.ts"], "write");
    expect(lock3.ok).toBe(true);
  });

  it("shares peer edit awareness across sessions on the same workspace", () => {
    const cwd = process.cwd();
    recordPeerFileEdit(cwd, "sess-1", "src/auth.ts", "multiEdit");

    // Same session doesn't see its own edits as peer activity
    expect(formatPeerActivityBlock(cwd, "sess-1")).toBe("");

    // Peer session sees sess-1's recent edit
    const peerBlock = formatPeerActivityBlock(cwd, "sess-2");
    expect(peerBlock).toContain("<projectPeerActivity>");
    expect(peerBlock).toContain("src/auth.ts");
    expect(peerBlock).toContain("sess-1");
  });
});
