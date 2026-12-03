/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import type { ToolCallView } from "@ninide/ui-state/session-store";
import { extractInlineDiffEntries } from "./streamingDiff";

describe("streamingDiff", () => {
  it("extracts live streaming diff preview from partial JSON and structured rawInput", () => {
    const streamingEdit: ToolCallView = {
      toolCallId: "tc-stream-edit",
      title: "edit",
      kind: "edit",
      status: "in_progress",
      content: [],
      partial: true,
      partialResult: '{"path":"src/index.ts","oldText":"const a = 1;\\nconst b = 2;","newText":"const a = 10;\\nconst c = 3',
    };

    const entries = extractInlineDiffEntries(streamingEdit);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      path: "src/index.ts",
      basename: "index.ts",
      isStreaming: true,
    });
    expect(entries[0]?.added).toBeGreaterThanOrEqual(2);
    expect(entries[0]?.removed).toBeGreaterThanOrEqual(1);
  });

  it("extracts multi-file previews for in_progress multiEdit and completed diff payloads", () => {
    const multiStreaming: ToolCallView = {
      toolCallId: "tc-multi",
      title: "multiEdit",
      kind: "multiEdit",
      status: "in_progress",
      content: [],
      rawInput: {
        edits: [
          { path: "src/a.ts", oldText: "foo()", newText: "bar()" },
          { path: "src/b.ts", oldText: "1\n2", newText: "1\n2\n3" },
        ],
      },
    };
    const streamingEntries = extractInlineDiffEntries(multiStreaming);
    expect(streamingEntries).toHaveLength(2);
    expect(streamingEntries[0]?.basename).toBe("a.ts");
    expect(streamingEntries[1]?.basename).toBe("b.ts");

    const completedEdit: ToolCallView = {
      toolCallId: "tc-done",
      title: "edit",
      kind: "edit",
      status: "completed",
      content: [
        {
          type: "diff",
          diff: {
            path: "C:/repo/src/index.ts",
            old: "",
            new: "",
            added: 1,
            removed: 1,
            firstChangedLine: 256,
            patch: "--- src/index.ts\n+++ src/index.ts\n@@ -255,3 +255,3 @@\n const norm = x;\n-if (!oldCheck) {\n+if (!newCheck) {\n return null;\n",
          },
        },
      ],
    };
    const doneEntries = extractInlineDiffEntries(completedEdit);
    expect(doneEntries).toHaveLength(1);
    expect(doneEntries[0]).toMatchObject({
      basename: "index.ts",
      added: 1,
      removed: 1,
      firstChangedLine: 256,
      isStreaming: false,
    });
    expect(doneEntries[0]?.lines.some((l) => l.kind === "del" && l.oldLine === 256)).toBe(true);
    expect(doneEntries[0]?.lines.some((l) => l.kind === "add" && l.newLine === 256)).toBe(true);
  });
});
