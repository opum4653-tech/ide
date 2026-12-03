/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@ninide/ui-state/session-store";
import { aggregateFileChanges } from "./fileChanges";
import { clusterToolCalls } from "../ui/messagePartRenderables";
import { sessionEntriesToChatMessages } from "@ninide/ui-contract/pi-client";

describe("fileChanges & inline diff timeline integration", () => {
  it("computes real diff line deltas instead of total file line count when hunks are absent", () => {
    const messages: ChatMessage[] = [
      {
        id: "m1",
        role: "assistant",
        complete: true,
        parts: [
          {
            kind: "tool_call",
            toolCall: {
              toolCallId: "tc-1",
              title: "edit",
              kind: "edit",
              status: "completed",
              content: [
                {
                  type: "diff",
                  diff: {
                    path: "src/app.ts",
                    old: "1\n2\n3\n4\n5\n6\n7\n8\n9\n10",
                    new: "1\n2\n3\nchanged-4\n5\n6\n7\n8\n9\n10\n11",
                  },
                },
              ],
            },
          },
        ],
      },
    ];

    const summary = aggregateFileChanges(messages);
    expect(summary.totalFiles).toBe(1);
    expect(summary.totalAdded).toBe(2);
    expect(summary.totalRemoved).toBe(1);
  });

  it("keeps file edit tools ungrouped inline while grouping read/search explore tools", () => {
    const parts: ChatMessage["parts"] = [
      {
        kind: "tool_call",
        toolCall: { toolCallId: "r1", title: "read", kind: "read", status: "completed", startedAt: 1000, content: [] },
      },
      {
        kind: "tool_call",
        toolCall: { toolCallId: "s1", title: "grep", kind: "grep", status: "completed", startedAt: 1050, content: [] },
      },
      {
        kind: "tool_call",
        toolCall: { toolCallId: "e1", title: "edit", kind: "edit", status: "completed", startedAt: 1100, content: [] },
      },
      {
        kind: "tool_call",
        toolCall: { toolCallId: "e2", title: "edit", kind: "edit", status: "completed", startedAt: 1150, content: [] },
      },
    ];

    const clusters = clusterToolCalls(parts);
    expect(clusters).toHaveLength(3);
    expect(clusters[0]).toMatchObject({ kind: "parallel", toolCallIds: ["r1", "s1"] });
    expect(clusters[1]).toMatchObject({ kind: "single", toolCallId: "e1" });
    expect(clusters[2]).toMatchObject({ kind: "single", toolCallId: "e2" });
  });

  it("preserves and reconstructs DiffContent from persisted Pi session entries", () => {
    const entries = [
      {
        type: "message",
        id: "u1",
        timestamp: "2026-12-03T10:00:00Z",
        message: { role: "user", content: [{ type: "text", text: "Fix bug" }] },
      },
      {
        type: "message",
        id: "a1",
        timestamp: "2026-12-03T10:00:01Z",
        message: {
          role: "assistant",
          content: [
            { type: "toolCall", id: "call-1", name: "edit", arguments: { path: "src/index.ts" } },
          ],
        },
      },
      {
        type: "message",
        id: "t1",
        timestamp: "2026-12-03T10:00:02Z",
        message: {
          role: "toolResult",
          toolCallId: "call-1",
          isError: false,
          content: [{ type: "text", text: "Successfully replaced 1 block(s)" }],
          details: {
            firstChangedLine: 2,
            patch: "--- src/index.ts\n+++ src/index.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n ctx\n",
          },
        },
      },
    ] as unknown as Parameters<typeof sessionEntriesToChatMessages>[0];

    const projected = sessionEntriesToChatMessages(entries);
    const assistant = projected.messages.find((m) => m.role === "assistant");
    const tcPart = assistant?.parts.find((p) => p.kind === "tool_call");
    expect(tcPart && tcPart.kind === "tool_call" ? tcPart.toolCall.content[0] : undefined).toMatchObject({
      type: "diff",
      diff: { path: "src/index.ts", firstChangedLine: 2 },
    });
  });

  it("clusters up to 8 concurrent inspection tools launched across a 10s multi-tool burst", () => {
    const names = ["ls", "fsTree", "find", "grep", "grep", "read", "read", "astOutline"];
    const parts: ChatMessage["parts"] = names.map((name, idx) => ({
      kind: "tool_call",
      toolCall: {
        toolCallId: `batch-${idx + 1}`,
        title: name,
        kind: name,
        status: "completed",
        startedAt: 1000 + idx * 900,
        content: [],
      },
    }));

    const clusters = clusterToolCalls(parts);
    expect(clusters).toHaveLength(1);
    expect(clusters[0]).toMatchObject({
      kind: "parallel",
      toolCallIds: parts.map((p) => (p.kind === "tool_call" ? p.toolCall.toolCallId : "")),
    });
  });

  it("docks FileChangesComposerBar narrower behind the composer with 3-sided corners and compact uniform 3 buttons", () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../..");
    const messagesCss = readFileSync(join(root, "src/ninide/workbench/browser/styles/messages.css"), "utf8");
    const sidebarCss = readFileSync(join(root, "src/ninide/workbench/browser/styles/sidebarMenus.css"), "utf8");
    const barTsx = readFileSync(join(root, "src/ninide/workbench/contrib/conversation/src/parts/FileChangesComposerBar.tsx"), "utf8");

    expect(messagesCss).toContain("width: calc(100% - 28px)");
    expect(messagesCss).toContain("border-bottom: 0");
    expect(messagesCss).toContain("margin: 0 auto -12px");
    expect(messagesCss).toContain("grid-auto-columns: 1fr");
    expect(messagesCss).toContain("height: 22px");
    expect(messagesCss).toContain("min-width: 56px");
    expect(messagesCss).not.toContain("file-changes-composer-bar__copy");
    expect(barTsx).not.toContain("file-changes-composer-bar__copy");
    expect(sidebarCss).toContain("z-index: 2");
  });
});
