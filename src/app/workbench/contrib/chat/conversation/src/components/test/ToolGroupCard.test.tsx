// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@app/state/sessionStore";
import type { ActivityGroupCluster } from "@/lib/ui/timelineUtils";
import { ToolGroupCard } from "../UnifiedChatCard";

vi.mock("@app/theme/client", () => ({
  useThemeSnapshot: (sel: (s: { current: () => "light" | "dark" }) => unknown) =>
    sel({ current: () => "dark" }),
}));

vi.mock("../conversationSlots", () => ({
  ConversationMarkdown: ({ text }: { text: string }) => <div data-testid="mock-md">{text}</div>,
}));

afterEach(() => {
  cleanup();
  useSessionStore.getState().reset();
});

describe("ToolGroupCard (OpenHands EventGroup parity)", () => {
  it("preserves user expansion state across remounts when additional tools join the live cluster", () => {
    const initialCluster: ActivityGroupCluster = {
      kind: "parallel",
      groupKey: "phase-thought-0",
      toolCallIds: ["t1"],
      parts: [
        { kind: "thought", text: "Checking config first" },
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t1",
            title: "read",
            kind: "read",
            status: "completed",
            rawInput: { path: "package.json" },
            content: [],
          },
        },
      ],
      toolCalls: [
        {
          toolCallId: "t1",
          title: "read",
          kind: "read",
          status: "completed",
          rawInput: { path: "package.json" },
          content: [],
        },
      ],
    };

    const view1 = render(
      <ToolGroupCard
        cluster={initialCluster}
        persistenceKey="msg-1:phase-thought-0"
        isLive
        isStreaming
        complete={false}
      />,
    );

    const toggle1 = screen.getByTestId("tool-group-summary").querySelector("button")!;
    expect(toggle1.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle1);
    expect(toggle1.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("group-nested-thought").querySelector(".chat-card__nested-thought-header")?.textContent).toBe("Thought");
    expect(screen.getByTestId("group-nested-thought").textContent).toContain("Checking config first");

    view1.unmount();

    const grownCluster: ActivityGroupCluster = {
      ...initialCluster,
      toolCallIds: ["t1", "t2"],
      parts: [
        ...initialCluster.parts,
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t2",
            title: "bash",
            kind: "bash",
            status: "in_progress",
            rawInput: { command: "pnpm test" },
            content: [],
          },
        },
      ],
      toolCalls: [
        ...initialCluster.toolCalls,
        {
          toolCallId: "t2",
          title: "bash",
          kind: "bash",
          status: "in_progress",
          rawInput: { command: "pnpm test" },
          content: [],
        },
      ],
    };

    render(
      <ToolGroupCard
        cluster={grownCluster}
        persistenceKey="msg-1:phase-thought-0"
        isLive
        isStreaming
        complete={false}
      />,
    );

    const toggle2 = screen.getByTestId("tool-group-summary").querySelector("button")!;
    expect(toggle2.getAttribute("aria-expanded")).toBe("true");
    expect(toggle2.getAttribute("aria-label")).toContain("Running pnpm test");
  });

  it("shows cumulative inner tool summary in collapsed header instead of stale historical thinking or 'N steps done' when paused between tools", () => {
    const pausedCluster: ActivityGroupCluster = {
      kind: "parallel",
      groupKey: "phase-thought-1",
      toolCallIds: ["t1"],
      parts: [
        { kind: "thought", text: "Comparing harness endpoints against SDK client" },
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t1",
            title: "read",
            kind: "read",
            status: "completed",
            startedAt: 1000,
            completedAt: 4000,
            rawInput: { path: "src/harness.ts", offset: 1, limit: 80 },
            content: [],
          },
        },
      ],
      toolCalls: [
        {
          toolCallId: "t1",
          title: "read",
          kind: "read",
          status: "completed",
          startedAt: 1000,
          completedAt: 4000,
          rawInput: { path: "src/harness.ts", offset: 1, limit: 80 },
          content: [],
        },
      ],
    };

    render(
      <ToolGroupCard
        cluster={pausedCluster}
        persistenceKey="msg-2:phase-thought-1"
        isLive
        isStreaming
        complete={false}
        activeFocus="Thinking (5) FLASH: stale initial focus"
      />,
    );

    const card = screen.getByTestId("tool-group-summary");
    expect(card.textContent).toContain("Read");
    expect(card.textContent).toContain("src/harness.ts #L1-80");
    expect(card.textContent).toContain("3s");
    expect(card.textContent).not.toContain("stale initial focus");
    expect(card.textContent).not.toContain("steps done");
    expect(card.textContent).not.toContain("1/1");
  });

  it("updates collapsed header dynamically to running tool and auto-retry countdown without freezing on stale Thinking focus", () => {
    useSessionStore.getState().applyPhaseEvent({
      type: "tool_start",
      toolCallId: "t2",
      toolName: "grep",
    });

    const runningCluster: ActivityGroupCluster = {
      kind: "parallel",
      groupKey: "phase-running-sync-1",
      toolCallIds: ["t1", "t2"],
      parts: [
        { kind: "thought", text: "Old historical thought", complete: true },
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t1",
            title: "read",
            kind: "read",
            status: "completed",
            rawInput: { path: "popup.js" },
            content: [],
          },
        },
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t2",
            title: "grep",
            kind: "grep",
            status: "in_progress",
            rawInput: { pattern: "FETCH_TEXT_RESOURCE" },
            content: [],
          },
        },
      ],
      toolCalls: [
        {
          toolCallId: "t1",
          title: "read",
          kind: "read",
          status: "completed",
          rawInput: { path: "popup.js" },
          content: [],
        },
        {
          toolCallId: "t2",
          title: "grep",
          kind: "grep",
          status: "in_progress",
          rawInput: { pattern: "FETCH_TEXT_RESOURCE" },
          content: [],
        },
      ],
    };

    const { rerender } = render(
      <ToolGroupCard
        cluster={runningCluster}
        persistenceKey="msg-2b:phase-running-sync-1"
        isLive
        isStreaming
        complete={false}
        activeFocus="Thinking (5) FLASH: FETCH_TEXT_RESOURCE"
      />,
    );

    const card = screen.getByTestId("tool-group-summary");
    expect(card.textContent).toContain("Searching");
    expect(card.textContent).toContain("FETCH_TEXT_RESOURCE");
    expect(card.textContent).not.toContain("FLASH");

    useSessionStore.getState().applyPhaseEvent({
      type: "retry_start",
      attempt: 1,
      maxAttempts: 6,
      delayMs: 3000,
      reason: "Model currently unavailable",
    });
    rerender(
      <ToolGroupCard
        cluster={runningCluster}
        persistenceKey="msg-2b:phase-running-sync-1"
        isLive
        isStreaming
        complete={false}
        activeFocus="Thinking (5) FLASH: FETCH_TEXT_RESOURCE"
      />,
    );

    expect(card.textContent).toContain("Model unavailable, retrying in");
    expect(card.textContent).toContain("(attempt 1/6)");
  });

  it("displays real activeFocus cleanly inside the live collapsed group header", () => {
    const liveCluster: ActivityGroupCluster = {
      kind: "parallel",
      groupKey: "phase-focus-0",
      toolCallIds: ["t1"],
      parts: [
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t1",
            title: "read",
            kind: "read",
            status: "completed",
            startedAt: 1000,
            completedAt: 3000,
            rawInput: { path: "src/index.ts" },
            content: [],
          },
        },
      ],
      toolCalls: [
        {
          toolCallId: "t1",
          title: "read",
          kind: "read",
          status: "completed",
          startedAt: 1000,
          completedAt: 3000,
          rawInput: { path: "src/index.ts" },
          content: [],
        },
      ],
    };

    render(
      <ToolGroupCard
        cluster={liveCluster}
        persistenceKey="msg-3:phase-focus-0"
        isLive
        isStreaming
        complete={false}
        activeFocus="Auditing workspace git CWD behavior"
      />,
    );

    const card = screen.getByTestId("tool-group-summary");
    expect(card.textContent).toContain("Auditing workspace git CWD behavior");
    expect(card.textContent).toContain("2s");
    expect(card.querySelector(".ob-shining-text")?.textContent).toContain("Auditing workspace git CWD behavior");
    expect(card.querySelector("[data-testid='wb-dot-spinner']")).toBeTruthy();
    expect(card.querySelector("[data-testid='wb-reading-indicator']")).toBeNull();
  });

  it("shows the open-book ReadingIndicator ONLY during memory/history recall tool calls", () => {
    const memoryCluster: ActivityGroupCluster = {
      kind: "parallel",
      groupKey: "phase-memory-0",
      toolCallIds: ["tm1"],
      parts: [
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "tm1",
            title: "memory_recall",
            kind: "memory_recall",
            status: "in_progress",
            startedAt: Date.now() - 1000,
            rawInput: { query: "previous refactor" },
            content: [],
          },
        },
      ],
      toolCalls: [
        {
          toolCallId: "tm1",
          title: "memory_recall",
          kind: "memory_recall",
          status: "in_progress",
          startedAt: Date.now() - 1000,
          rawInput: { query: "previous refactor" },
          content: [],
        },
      ],
    };

    render(
      <ToolGroupCard
        cluster={memoryCluster}
        persistenceKey="msg-mem:phase-memory-0"
        isLive
        isStreaming
        complete={false}
      />,
    );

    const card = screen.getByTestId("tool-group-summary");
    expect(card.querySelector("[data-testid='wb-reading-indicator']")).toBeTruthy();
  });

  it("collapses settled multi-tool groups to unique context-specific summaries with inline duration", () => {
    const settledCluster: ActivityGroupCluster = {
      kind: "parallel",
      groupKey: "phase-settled-0",
      toolCallIds: ["t1", "t2"],
      parts: [
        { kind: "thought", text: "Checking layout CSS" },
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t1",
            title: "read",
            kind: "read",
            status: "completed",
            startedAt: 1_700_000_000_000,
            completedAt: 1_700_000_060_000,
            rawInput: { path: "settings.css" },
            content: [],
          },
        },
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t2",
            title: "bash",
            kind: "bash",
            status: "completed",
            startedAt: 1_700_000_060_000,
            completedAt: 1_700_000_180_000,
            rawInput: { command: "pnpm build:renderer" },
            content: [],
          },
        },
      ],
      toolCalls: [
        {
          toolCallId: "t1",
          title: "read",
          kind: "read",
          status: "completed",
          startedAt: 1_700_000_000_000,
          completedAt: 1_700_000_060_000,
          rawInput: { path: "settings.css" },
          content: [],
        },
        {
          toolCallId: "t2",
          title: "bash",
          kind: "bash",
          status: "completed",
          startedAt: 1_700_000_060_000,
          completedAt: 1_700_000_180_000,
          rawInput: { command: "pnpm build:renderer" },
          content: [],
        },
      ],
    };

    render(
      <ToolGroupCard
        cluster={settledCluster}
        persistenceKey="msg-4:phase-settled-0"
        isLive={false}
        isStreaming={false}
        complete
      />,
    );

    const card = screen.getByTestId("tool-group-summary");
    const button = card.querySelector("button")!;
    expect(button.textContent).toContain("Checked settings.css & ran 1 command");
    expect(button.textContent).toContain("3m");
    expect(button.textContent).not.toContain("Worked for");
    expect(button.getAttribute("aria-label")).toContain("Read 1 file, ran 1 command");
    expect(card.querySelector(".ob-shining-text")).toBeNull();
    expect(card.querySelector("[data-testid='wb-reading-indicator']")).toBeNull();

    // Clicking anywhere on the full-width header bar (not just text) toggles the dropdown.
    const header = card.querySelector(".chat-card__header")!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(header);
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows an inline Working indicator inside an expanded live ToolGroupCard between tools", () => {
    const liveIdleCluster: ActivityGroupCluster = {
      kind: "parallel",
      groupKey: "phase-live-idle-0",
      toolCallIds: ["t1"],
      parts: [
        {
          kind: "tool_call",
          toolCall: {
            toolCallId: "t1",
            title: "find",
            kind: "find",
            status: "completed",
            startedAt: Date.now() - 4000,
            completedAt: Date.now() - 1000,
            rawInput: { pattern: "*" },
            content: [],
          },
        },
      ],
      toolCalls: [
        {
          toolCallId: "t1",
          title: "find",
          kind: "find",
          status: "completed",
          startedAt: Date.now() - 4000,
          completedAt: Date.now() - 1000,
          rawInput: { pattern: "*" },
          content: [],
        },
      ],
    };

    const { rerender } = render(
      <ToolGroupCard
        cluster={liveIdleCluster}
        persistenceKey="msg-5:phase-live-idle-0"
        isLive
        isStreaming
        complete={false}
        activeFocus="Auditing popup bundle"
      />,
    );

    const button = screen.getByTestId("tool-group-summary").querySelector("button")!;
    fireEvent.click(button);

    const nestedWorking = screen.getByTestId("group-nested-working");
    expect(nestedWorking.textContent).toContain("Thinking · Auditing popup bundle");
    expect(nestedWorking.querySelector("[data-testid='wb-dot-spinner']")).toBeTruthy();
    expect(nestedWorking.querySelector("[data-testid='wb-reading-indicator']")).toBeNull();

    rerender(
      <ToolGroupCard
        cluster={liveIdleCluster}
        persistenceKey="msg-5:phase-live-idle-0"
        isLive
        isStreaming
        complete={false}
      />,
    );
    expect(screen.getByTestId("group-nested-working").textContent).toContain("Thinking");
    expect(screen.getByTestId("group-nested-working").textContent).not.toContain("Working");

    rerender(
      <ToolGroupCard
        cluster={liveIdleCluster}
        persistenceKey="msg-5:phase-live-idle-0"
        isLive={false}
        isStreaming={false}
        complete
      />,
    );

    expect(screen.queryByTestId("group-nested-working")).toBeNull();
  });
});
