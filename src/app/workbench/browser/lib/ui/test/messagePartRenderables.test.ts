/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import type { MessagePart } from "@app/ui-state/session-store";
import { buildPartRenderables } from "../messagePartRenderables";

describe("OpenHands-parity activity grouping (buildPartRenderables)", () => {
  it("folds consecutive thoughts, reads, searches, and commands into one group without 15s split", () => {
    const parts: MessagePart[] = [
      { kind: "thought", text: "Scanning project layout" },
      {
        kind: "tool_call",
        toolCall: {
          toolCallId: "t1",
          title: "read",
          kind: "read",
          status: "completed",
          startedAt: 1_000,
          content: [],
        },
      },
      { kind: "thought", text: "Running test command next" },
      {
        kind: "tool_call",
        toolCall: {
          toolCallId: "t2",
          title: "bash",
          kind: "bash",
          status: "completed",
          startedAt: 45_000,
          content: [],
        },
      },
    ];

    const renderables = buildPartRenderables(parts);
    expect(renderables).toHaveLength(1);
    expect(renderables[0]?.type).toBe("cluster");
    if (renderables[0]?.type === "cluster") {
      expect(renderables[0].cluster.groupKey).toBe("phase-thought-0");
      expect(renderables[0].cluster.parts).toHaveLength(4);
      expect(renderables[0].cluster.toolCallIds).toEqual(["t1", "t2"]);
    }
  });

  it("keeps groupKey immutable as more tools stream into the same active phase", () => {
    const step1: MessagePart[] = [
      { kind: "thought", text: "Thinking..." },
      {
        kind: "tool_call",
        toolCall: { toolCallId: "tc-a", title: "grep", kind: "grep", status: "in_progress", content: [] },
      },
    ];
    const step2: MessagePart[] = [
      ...step1,
      {
        kind: "tool_call",
        toolCall: { toolCallId: "tc-b", title: "read", kind: "read", status: "in_progress", content: [] },
      },
    ];

    const r1 = buildPartRenderables(step1, { isStreaming: true });
    const r2 = buildPartRenderables(step2, { isStreaming: true });
    expect(r1).toHaveLength(1);
    expect(r2).toHaveLength(1);
    expect(r1[0]?.type === "cluster" ? r1[0].cluster.groupKey : "").toBe(
      r2[0]?.type === "cluster" ? r2[0].cluster.groupKey : "",
    );
  });

  it("breaks groups at visible text replies, file edits, and askQuestions, starting a fresh dropdown afterward", () => {
    const parts: MessagePart[] = [
      { kind: "thought", text: "Inspecting first" },
      {
        kind: "tool_call",
        toolCall: { toolCallId: "r1", title: "read", kind: "read", status: "completed", content: [] },
      },
      {
        kind: "tool_call",
        toolCall: { toolCallId: "e1", title: "edit", kind: "edit", status: "completed", content: [] },
      },
      { kind: "text", text: "Applied fix; running verification now." },
      { kind: "thought", text: "Testing fix" },
      {
        kind: "tool_call",
        toolCall: { toolCallId: "b1", title: "bash", kind: "bash", status: "in_progress", content: [] },
      },
    ];

    const renderables = buildPartRenderables(parts, { isStreaming: true });
    expect(renderables.map((r) => r.type)).toEqual(["cluster", "part", "part", "cluster"]);
    if (renderables[0]?.type === "cluster" && renderables[3]?.type === "cluster") {
      expect(renderables[0].cluster.toolCallIds).toEqual(["r1"]);
      expect(renderables[3].cluster.toolCallIds).toEqual(["b1"]);
    }
  });
});
