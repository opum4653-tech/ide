/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { sessionEntriesToChatMessages } from "../ninsorAgentClient";

type NinsorAgentSessionEntry = Parameters<typeof sessionEntriesToChatMessages>[0][number];

function msgEntry(
  id: string,
  role: "user" | "assistant",
  content: Array<Record<string, unknown>>,
  timestamp: number,
  extra?: Record<string, unknown>,
): NinsorAgentSessionEntry {
  return {
    type: "message",
    id,
    parentId: null,
    timestamp: new Date(timestamp).toISOString(),
    message: {
      role,
      content,
      timestamp,
      ...extra,
    } as NinsorAgentSessionEntry["message"],
  };
}

describe("sessionEntriesToChatMessages", () => {
  it("merges consecutive non-errored assistant entries and skips synthetic Brain follow-up user entries", () => {
    const entries: NinsorAgentSessionEntry[] = [
      msgEntry("u1", "user", [{ type: "text", text: "Fix the CSS file" }], 1000),
      msgEntry(
        "a1",
        "assistant",
        [
          { type: "text", text: "Inspecting layout." },
          { type: "toolCall", id: "tc1", name: "edit", arguments: { path: "a.css" } },
        ],
        2000,
        { stopReason: "toolUse" },
      ),
      msgEntry(
        "u-synth-1",
        "user",
        [{ type: "text", text: "Self-critic check flagged missing verification before completion:\n- Run tests" }],
        3000,
      ),
      msgEntry(
        "a2",
        "assistant",
        [
          { type: "toolCall", id: "tc2", name: "bash", arguments: { command: "pnpm test" } },
          { type: "text", text: "Verified and complete." },
        ],
        4000,
        { stopReason: "stop" },
      ),
      msgEntry("u-synth-2", "user", [{ type: "text", text: "[TripWire Corrective Retry]: check output" }], 5000),
      msgEntry(
        "a3",
        "assistant",
        [{ type: "text", text: "Double-checked." }],
        6000,
        { stopReason: "stop" },
      ),
    ];

    const projection = sessionEntriesToChatMessages(entries);
    expect(projection.messages).toHaveLength(2);
    expect(projection.messages[0]!.role).toBe("user");
    expect(projection.messages[0]!.parts).toEqual([{ kind: "text", text: "Fix the CSS file" }]);

    const mergedAssistant = projection.messages[1]!;
    expect(mergedAssistant.role).toBe("assistant");
    expect(mergedAssistant.id).toBe("a1");
    expect(mergedAssistant.createdAt).toBe(2000);
    expect(mergedAssistant.completedAt).toBe(6000);
    expect(mergedAssistant.parts.map((p) => p.kind)).toEqual([
      "text",
      "tool_call",
      "tool_call",
      "text",
      "text",
    ]);
  });

  it("keeps errored assistant entries separate from subsequent retry responses", () => {
    const entries: NinsorAgentSessionEntry[] = [
      msgEntry("u1", "user", [{ type: "text", text: "Run task" }], 1000),
      msgEntry(
        "a-err",
        "assistant",
        [{ type: "text", text: "Partial" }],
        2000,
        { stopReason: "error", errorMessage: "Network lost" },
      ),
      msgEntry(
        "a-ok",
        "assistant",
        [{ type: "text", text: "Recovered" }],
        3000,
        { stopReason: "stop" },
      ),
    ];

    const projection = sessionEntriesToChatMessages(entries);
    expect(projection.messages).toHaveLength(3);
    expect(projection.messages[1]!.error?.message).toBe("Network lost");
    expect(projection.messages[2]!.parts).toEqual([{ kind: "text", text: "Recovered" }]);
  });

  it("omits retry attempts tombstoned by context_edit replacement:null and keeps only the final error", () => {
    const entries: NinsorAgentSessionEntry[] = [
      msgEntry("u1", "user", [{ type: "text", text: "hi" }], 1000),
      msgEntry("e1", "assistant", [], 2000, { stopReason: "error", errorMessage: "429: rate limit 1" }),
      { type: "context_edit", id: "ce1", parentId: "e1", timestamp: new Date(2050).toISOString(), targetId: "e1", replacement: null },
      msgEntry("e2", "assistant", [], 3000, { stopReason: "error", errorMessage: "429: rate limit 2" }),
      { type: "context_edit", id: "ce2", parentId: "e2", timestamp: new Date(3050).toISOString(), targetId: "e2", replacement: null },
      msgEntry("e3", "assistant", [], 4000, { stopReason: "error", errorMessage: "429: rate limit 3" }),
      { type: "context_edit", id: "ce3", parentId: "e3", timestamp: new Date(4050).toISOString(), targetId: "e3", replacement: null },
      msgEntry("e4", "assistant", [], 5000, { stopReason: "rate_limit", errorMessage: "429: final rate limit" }),
    ];

    const projection = sessionEntriesToChatMessages(entries);
    expect(projection.messages).toHaveLength(2);
    expect(projection.messages[0]!.role).toBe("user");
    expect(projection.messages[1]!.id).toBe("e4");
    expect(projection.messages[1]!.error?.message).toBe("429: final rate limit");
  });

  it("applies non-null context_edit replacement content", () => {
    const entries: NinsorAgentSessionEntry[] = [
      msgEntry("u1", "user", [{ type: "text", text: "hello" }], 1000),
      msgEntry("a1", "assistant", [{ type: "text", text: "old draft" }], 2000, { stopReason: "stop" }),
      {
        type: "context_edit",
        id: "ce1",
        parentId: "a1",
        timestamp: new Date(2100).toISOString(),
        targetId: "a1",
        replacement: { content: "replaced text" },
      },
    ];

    const projection = sessionEntriesToChatMessages(entries);
    expect(projection.messages).toHaveLength(2);
    expect(projection.messages[1]!.parts).toEqual([{ kind: "text", text: "replaced text" }]);
  });
});
