// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActivityGroupCluster } from "@/lib/ui/timelineUtils";
import { ToolGroupCard } from "../UnifiedChatCard";

vi.mock("@app/ui-theme/client", () => ({
  useThemeSnapshot: (sel: (s: { current: () => "light" | "dark" }) => unknown) =>
    sel({ current: () => "dark" }),
}));

vi.mock("../conversationSlots", () => ({
  ConversationMarkdown: ({ text }: { text: string }) => <div data-testid="mock-md">{text}</div>,
}));

afterEach(() => {
  cleanup();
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

  it("shows live thought excerpt in collapsed header without 'N steps done' or N/N when paused between tools", () => {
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
      />,
    );

    const card = screen.getByTestId("tool-group-summary");
    expect(card.textContent).toContain("Comparing harness endpoints against SDK client");
    expect(card.textContent).toContain("3s");
    expect(card.textContent).not.toContain("steps done");
    expect(card.textContent).not.toContain("1/1");
    expect(card.textContent).not.toContain("read 1 file");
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

    // Clicking anywhere on the full-width header bar (not just text) toggles the dropdown.
    const header = card.querySelector(".chat-card__header")!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(header);
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });
});
