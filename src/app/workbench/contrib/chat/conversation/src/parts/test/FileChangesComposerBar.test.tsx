// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage } from "@app/state/sessionStore";
import { useSubagentStore } from "@app/state/subagentStore";
import { useFileReviewStore } from "@app/state/fileReviewStore";

import { FileChangesComposerBar } from "../FileChangesComposerBar";

const mockClient = vi.hoisted(() => {
  const decisionsBySession = new Map<
    string,
    Array<{ path: string; action: "keep" | "undo"; toolCallIds: string[]; decidedAt: number }>
  >();
  const undoResultByPath = new Map<
    string,
    { ok: boolean; restored: boolean; deleted: boolean; path?: string }
  >();

  return {
    decisionsBySession,
    undoResultByPath,
    rewindExecute: vi.fn(async () => undefined),
    sessionKeepFile: vi.fn(async (
      sessionId: string,
      filePath?: string,
      options?: {
        toolCallIds?: readonly string[];
        files?: ReadonlyArray<{ filePath: string; toolCallIds?: readonly string[] }>;
      },
    ) => {
      const existing = decisionsBySession.get(sessionId) ?? [];
      if (filePath) {
        decisionsBySession.set(sessionId, [
          ...existing.filter((d) => d.path !== filePath),
          { path: filePath, action: "keep", toolCallIds: [...(options?.toolCallIds ?? [])], decidedAt: Date.now() },
        ]);
        return { ok: true, cleared: 1 };
      }
      const items = options?.files ?? [];
      const next = [...existing];
      for (const f of items) {
        next.push({ path: f.filePath, action: "keep", toolCallIds: [...(f.toolCallIds ?? [])], decidedAt: Date.now() });
      }
      decisionsBySession.set(sessionId, next);
      return { ok: true, cleared: items.length };
    }),
    sessionUndoFile: vi.fn(async (
      sessionId: string,
      filePath: string,
      options?: { toolCallIds?: readonly string[] },
    ) => {
      const override = undoResultByPath.get(filePath);
      if (override && !override.ok) return override;
      const existing = decisionsBySession.get(sessionId) ?? [];
      decisionsBySession.set(sessionId, [
        ...existing.filter((d) => d.path !== filePath),
        { path: filePath, action: "undo", toolCallIds: [...(options?.toolCallIds ?? [])], decidedAt: Date.now() },
      ]);
      return override ?? { ok: true, restored: true, deleted: false, path: filePath };
    }),
    sessionFileDecisions: vi.fn(async (sessionId: string) => ({
      decisions: decisionsBySession.get(sessionId) ?? [],
      snapshotPaths: [],
    })),
  };
});

vi.mock("@app/contract/ninsorAgentClient", () => ({
  rewindExecute: mockClient.rewindExecute,
  rewindPoints: vi.fn(async () => []),
  sessionKeepFile: mockClient.sessionKeepFile,
  sessionUndoFile: mockClient.sessionUndoFile,
  sessionFileDecisions: mockClient.sessionFileDecisions,
}));

function makeDiffMessages(specs: Array<{ toolCallId: string; path: string; added?: number }>): ChatMessage[] {
  return [
    {
      id: "m-assistant",
      role: "assistant",
      complete: true,
      parts: specs.map((spec) => ({
        kind: "tool_call" as const,
        toolCall: {
          toolCallId: spec.toolCallId,
          title: "edit",
          kind: "edit",
          status: "completed" as const,
          content: [
            {
              type: "diff" as const,
              diff: {
                path: spec.path,
                old: "a",
                new: "b",
                added: spec.added ?? 1,
                removed: 1,
              },
            },
          ],
        },
      })),
    },
  ];
}

describe("FileChangesComposerBar Accept / Reject persistence & sequential controls", () => {
  beforeEach(() => {
    mockClient.decisionsBySession.clear();
    mockClient.undoResultByPath.clear();
    mockClient.sessionKeepFile.mockClear();
    mockClient.sessionUndoFile.mockClear();
    mockClient.sessionFileDecisions.mockClear();
    mockClient.rewindExecute.mockClear();
    useFileReviewStore.getState().resetAll();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows Accept/Reject for 1 file and Accept All/Reject All for >1 files, stepping down sequentially on Accept All", async () => {
    const observedCounts: string[] = [];
    mockClient.sessionKeepFile.mockImplementationOnce(async (sessionId, filePath, options) => {
      observedCounts.push(screen.getByTestId("file-changes-composer-bar").textContent ?? "");
      const existing = mockClient.decisionsBySession.get(sessionId) ?? [];
      if (filePath) {
        mockClient.decisionsBySession.set(sessionId, [
          ...existing.filter((d) => d.path !== filePath),
          { path: filePath, action: "keep", toolCallIds: [...(options?.toolCallIds ?? [])], decidedAt: Date.now() },
        ]);
      }
      return { ok: true, cleared: 1 };
    });

    const messages = makeDiffMessages([
      { toolCallId: "tc-1", path: "C:\\Repo\\src\\a.ts" },
      { toolCallId: "tc-2", path: "C:\\Repo\\src\\b.ts" },
      { toolCallId: "tc-3", path: "C:\\Repo\\src\\c.ts" },
    ]);

    render(<FileChangesComposerBar sessionId="sess-seq" cwd={"C:\\Repo"} messages={messages} />);

    await waitFor(() => {
      expect(screen.getByText("3 Files")).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Accept All" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject All" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Accept All" }));

    await waitFor(() => {
      expect(screen.getByText("2 Files")).toBeTruthy();
    });
    await waitFor(() => {
      expect(screen.getByText("1 File")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
    });
    await waitFor(() => {
      expect(screen.queryByTestId("file-changes-composer-bar")).toBeNull();
    });
    expect(mockClient.sessionKeepFile).toHaveBeenCalledTimes(3);
    expect(observedCounts[0]).toContain("3 Files");
  });

  it("does not reappear after Accept All when switching away to another session and returning", async () => {
    const messagesA = makeDiffMessages([
      { toolCallId: "tc-1", path: "C:\\Repo\\src\\a.ts" },
      { toolCallId: "tc-2", path: "C:\\Repo\\src\\b.ts" },
    ]);
    const messagesB = makeDiffMessages([{ toolCallId: "tc-b1", path: "C:\\Other\\c.ts" }]);

    const { rerender } = render(
      <FileChangesComposerBar sessionId="sess-a" cwd={"C:\\Repo"} messages={messagesA} />,
    );

    await waitFor(() => {
      expect(screen.getByText("2 Files")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Accept All" }));

    await waitFor(() => {
      expect(screen.queryByTestId("file-changes-composer-bar")).toBeNull();
    });

    // Switch to another session in the sidebar
    rerender(<FileChangesComposerBar sessionId="sess-b" cwd={"C:\\Other"} messages={messagesB} />);
    await waitFor(() => {
      expect(screen.getByText("1 File")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
    });

    // Simulate store reload / return to sess-a with persisted history (relative path reload too)
    useFileReviewStore.getState().resetAll();
    const reloadedMessagesA = makeDiffMessages([
      { toolCallId: "tc-1", path: "src/a.ts" },
      { toolCallId: "tc-2", path: "src/b.ts" },
    ]);
    rerender(<FileChangesComposerBar sessionId="sess-a" cwd={"C:\\Repo"} messages={reloadedMessagesA} />);

    await waitFor(() => {
      expect(mockClient.sessionFileDecisions).toHaveBeenCalledWith("sess-a", "C:\\Repo");
    });
    expect(screen.queryByTestId("file-changes-composer-bar")).toBeNull();
  });

  it("supports per-file Accept and Reject and stays persisted across session switches, only reappearing on new edits", async () => {
    const messagesA = makeDiffMessages([
      { toolCallId: "tc-1", path: "C:\\Repo\\src\\a.ts" },
      { toolCallId: "tc-2", path: "C:\\Repo\\src\\b.ts" },
    ]);

    const { rerender } = render(
      <FileChangesComposerBar sessionId="sess-1" cwd={"C:\\Repo"} messages={messagesA} />,
    );

    await waitFor(() => {
      expect(screen.getByText("2 Files")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /2 Files/i }));
    fireEvent.click(screen.getByRole("button", { name: "Accept a.ts" }));

    await waitFor(() => {
      expect(screen.getByText("1 File")).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: "Accept a.ts" })).toBeNull();

    // Switch away and back; only b.ts stays pending
    rerender(<FileChangesComposerBar sessionId="sess-2" cwd={"C:\\Other"} messages={[]} />);
    rerender(<FileChangesComposerBar sessionId="sess-1" cwd={"C:\\Repo"} messages={messagesA} />);
    await waitFor(() => {
      expect(screen.getByText("1 File")).toBeTruthy();
    });

    // Reject remaining b.ts individually
    fireEvent.click(screen.getByRole("button", { name: /1 File/i }));
    fireEvent.click(screen.getByRole("button", { name: "Reject b.ts" }));
    await waitFor(() => {
      expect(screen.queryByTestId("file-changes-composer-bar")).toBeNull();
    });

    // New edit tc-3 on a.ts makes ONLY a.ts pending again
    const nextMessages = makeDiffMessages([
      { toolCallId: "tc-1", path: "C:\\Repo\\src\\a.ts" },
      { toolCallId: "tc-2", path: "C:\\Repo\\src\\b.ts" },
      { toolCallId: "tc-3", path: "C:\\Repo\\src\\a.ts" },
    ]);
    rerender(<FileChangesComposerBar sessionId="sess-1" cwd={"C:\\Repo"} messages={nextMessages} />);
    await waitFor(() => {
      expect(screen.getByText("1 File")).toBeTruthy();
    });
  });

  it("only marks files reverted when rejectAll succeeds and never triggers rewindExecute fallback", async () => {
    const onToast = vi.fn();
    mockClient.undoResultByPath.set("C:\\Repo\\src\\missing.ts", {
      ok: false,
      restored: false,
      deleted: false,
    });
    const messages = makeDiffMessages([
      { toolCallId: "tc-1", path: "C:\\Repo\\src\\good.ts" },
      { toolCallId: "tc-2", path: "C:\\Repo\\src\\missing.ts" },
    ]);

    render(
      <FileChangesComposerBar sessionId="sess-partial" cwd={"C:\\Repo"} messages={messages} onToast={onToast} />,
    );

    await waitFor(() => {
      expect(screen.getByText("2 Files")).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Reject All" }));

    await waitFor(() => {
      expect(screen.getByText("1 File")).toBeTruthy();
      expect(onToast).toHaveBeenCalledWith("Reverted 1 file(s); 1 had no snapshot");
    });
    expect(mockClient.rewindExecute).not.toHaveBeenCalled();
  });

  it("displays running subagents in the composer bar with expand and collapse behavior", async () => {
    useSubagentStore.getState().applyEvent({
      sessionId: "sess-agents",
      phase: "spawned",
      subagentId: "cu-1",
      subagentType: "computerUse",
      description: "Open Notepad on Windows",
      status: "running",
      toolCallCount: 2,
    });

    render(<FileChangesComposerBar sessionId="sess-agents" cwd={"C:\\Repo"} messages={[]} />);

    await waitFor(() => {
      expect(screen.getByText("1 Agent · Running 1")).toBeTruthy();
    });

    const toggle = screen.getByRole("button", { name: /1 Agent/i });
    fireEvent.click(toggle);
    expect(screen.getByText("Open Notepad on Windows")).toBeTruthy();
    expect(screen.getByText("Running")).toBeTruthy();

    fireEvent.click(toggle);
    expect(screen.queryByText("Open Notepad on Windows")).toBeNull();

    useSubagentStore.getState().applyEvent({
      sessionId: "sess-agents",
      phase: "finished",
      subagentId: "cu-1",
      subagentType: "computerUse",
      description: "Open Notepad on Windows",
      status: "completed",
    });
    await waitFor(() => {
      expect(screen.queryByTestId("file-changes-composer-bar")).toBeNull();
    });
    useSubagentStore.getState().clearSession("sess-agents");
  });
});
