// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@app/ui-state/session-store";
import { RightPlanPanel } from "../RightPlanPanel";

afterEach(() => {
  cleanup();
  useSessionStore.getState().reset();
});

describe("RightPlanPanel", () => {
  it("never fabricates plan steps from ls, read, or grep tool calls", () => {
    const store = useSessionStore.getState();
    store.setSession("sess-explore");
    store.pushOptimisticUser("review project");
    store.setStreaming(true);
    const msgId = store.beginStreamingMessage();
    useSessionStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.id === msgId
          ? {
              ...m,
              parts: [
                {
                  kind: "tool_call",
                  toolCall: { toolCallId: "t-ls", title: "ls", kind: "ls", status: "completed", content: [] },
                },
                {
                  kind: "tool_call",
                  toolCall: { toolCallId: "t-read", title: "read", kind: "read", status: "completed", content: [] },
                },
                {
                  kind: "tool_call",
                  toolCall: { toolCallId: "t-grep", title: "grep", kind: "grep", status: "completed", content: [] },
                },
              ],
            }
          : m,
      ),
    }));

    render(<RightPlanPanel />);
    const panel = screen.getByTestId("right-plan-panel");
    expect(panel.textContent).toContain("Execution Plan (0/0)");
    expect(panel.textContent).toContain("No active execution plan for this session yet.");
    expect(panel.textContent).not.toContain("t-ls");
    expect(panel.textContent).not.toContain("read");
    expect(panel.textContent).not.toContain("grep");
  });

  it("renders real plan entries when plan state is present", () => {
    const store = useSessionStore.getState();
    store.setSession("sess-plan");
    store.setPlan({
      entries: [
        { content: "Decouple plan and tasks", status: "completed", priority: "high" },
        { content: "Add regression tests", status: "in_progress", priority: "medium" },
      ],
    });

    render(<RightPlanPanel />);
    const panel = screen.getByTestId("right-plan-panel");
    expect(panel.textContent).toContain("Execution Plan (1/2)");
    expect(panel.textContent).toContain("Decouple plan and tasks");
    expect(panel.textContent).toContain("Add regression tests");
  });
});
