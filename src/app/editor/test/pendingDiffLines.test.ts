/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@app/state/sessionStore";
import type { PersistedFileDecision } from "@app/state/fileReviewStore";
import { computePendingDiffLines } from "../pendingDiffLines";

function makeDiffMessage(opts: {
  toolCallId: string;
  path: string;
  oldText?: string;
  newText?: string;
  isNew?: boolean;
}): ChatMessage {
  return {
    id: `msg-${opts.toolCallId}`,
    role: "assistant",
    complete: true,
    createdAt: 1000,
    parts: [
      {
        kind: "tool_call",
        toolCall: {
          toolCallId: opts.toolCallId,
          title: opts.isNew ? "write" : "edit",
          kind: opts.isNew ? "write" : "edit",
          status: "completed",
          content: [
            {
              type: "diff",
              diff: {
                path: opts.path,
                old: opts.oldText ?? "",
                new: opts.newText ?? "",
                isNew: opts.isNew,
              },
            },
          ],
        },
      },
    ],
  };
}

describe("computePendingDiffLines", () => {
  it("marks all lines as added when a created file is pending review", () => {
    const content = "import os\n\ndef main():\n    return 1\n";
    const messages = [
      makeDiffMessage({
        toolCallId: "tc-new-1",
        path: "src/imei.py",
        oldText: "",
        newText: content,
        isNew: true,
      }),
    ];

    const res = computePendingDiffLines({
      filePath: "C:\\Repo\\src\\imei.py",
      currentContent: content,
      cwd: "C:\\Repo",
      messages,
    });

    expect(res.addedLines).toEqual([1, 2, 3, 4, 5]);
    expect(res.deletedAfterLines).toEqual([]);
  });

  it("highlights only added/edited lines against baseline for modified files", () => {
    const oldText = "line1\nline2\nline3\n";
    const newText = "line1\nline2_edited\nline3\nline4_added\n";
    const messages = [
      makeDiffMessage({
        toolCallId: "tc-edit-1",
        path: "src/app.py",
        oldText,
        newText,
        isNew: false,
      }),
    ];

    const res = computePendingDiffLines({
      filePath: "C:\\Repo\\src\\app.py",
      currentContent: newText,
      cwd: "C:\\Repo",
      messages,
    });

    expect(res.addedLines).toEqual([2, 4]);
    expect(res.deletedAfterLines).toEqual([1]);
  });

  it("clears highlights once the file changes are accepted or undone", () => {
    const content = "print('ok')\n";
    const messages = [
      makeDiffMessage({
        toolCallId: "tc-keep-1",
        path: "src/imei.py",
        oldText: "",
        newText: content,
        isNew: true,
      }),
    ];
    const decisions: Record<string, PersistedFileDecision> = {
      "c:/repo/src/imei.py": {
        path: "C:\\Repo\\src\\imei.py",
        action: "keep",
        toolCallIds: ["tc-keep-1"],
        decidedAt: 2000,
      },
    };

    const res = computePendingDiffLines({
      filePath: "C:\\Repo\\src\\imei.py",
      currentContent: content,
      cwd: "C:\\Repo",
      messages,
      sessionDecisions: decisions,
    });

    expect(res).toEqual({ addedLines: [], deletedAfterLines: [] });
  });
});
