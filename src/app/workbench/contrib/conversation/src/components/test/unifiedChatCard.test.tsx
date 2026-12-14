// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ToolCallView } from "@app/ui-state/session-store";
import { Tooltip } from "@app/ui-primitives";
import { ToolCallCard } from "../UnifiedChatCard";

describe("UnifiedChatCard browserAgent & clean streaming rendering", () => {
  afterEach(() => {
    cleanup();
  });
  it("renders browserAgent summary, reasoning excerpt, and nested browser steps inside UnifiedChatCard", () => {
    const payload = {
      ok: true,
      goal: "Verify layout and console on localhost:3000",
      url: "http://localhost:3000",
      title: "App",
      reasoningExcerpt: "Checking header overflow and console errors.",
      summary: "Verified mobile and desktop viewports with 0 runtime errors.",
      steps: [
        { tool: "browser_navigate", status: "completed", summary: "http://localhost:3000" },
        { tool: "browser_review_audit", status: "completed", summary: "audit" },
      ],
    };
    const tc: ToolCallView = {
      toolCallId: "tc-browser-agent-1",
      title: "browserAgent",
      kind: "browserAgent",
      status: "completed",
      rawInput: { goal: payload.goal, url: payload.url },
      content: [{ type: "text", text: JSON.stringify(payload) }],
    };

    const { container } = render(<ToolCallCard tc={tc} expandMode="expanded" />);

    expect(container.querySelector(".chat-card")).toBeTruthy();
    expect(container.querySelector(".chat-card__nested-list")).toBeTruthy();
    expect(container.querySelectorAll(".chat-card--nested").length).toBe(2);
    expect(screen.getByText(/Completed browser task/i)).toBeTruthy();
    expect(screen.getByText(/Checking header overflow and console errors\./)).toBeTruthy();
    expect(screen.getByText(/Verified mobile and desktop viewports with 0 runtime errors\./)).toBeTruthy();
    expect(screen.getByText("browser_navigate")).toBeTruthy();
    expect(screen.getByText("browser_review_audit")).toBeTruthy();
  });

  it("suppresses raw '{}' and status-only heartbeat JSON without showing 'Live output' chrome", () => {
    const runningTc: ToolCallView = {
      toolCallId: "tc-browser-running-1",
      title: "browserAgent",
      kind: "browserAgent",
      status: "in_progress",
      partial: true,
      partialResult: { status: "running", tool: "browser_get_snapshot" },
      content: [{ type: "text", text: "{}" }],
    };

    const { container } = render(<ToolCallCard tc={runningTc} expandMode="expanded" />);

    expect(screen.queryByText(/Live output/i)).toBeNull();
    expect(screen.queryByText("{}")).toBeNull();
    expect(container.querySelector(".tool-detail__streaming")).toBeNull();
  });

  it("shows 4-dot running spinner while terminal or file-read tool is active, then shows exit code or hides spinner on completion", () => {
    const runningCmd: ToolCallView = {
      toolCallId: "tc-cmd-spin-1",
      title: "bash",
      kind: "bash",
      status: "in_progress",
      rawInput: { command: "git status" },
      content: [],
    };
    const { container: cmdRunning } = render(<ToolCallCard tc={runningCmd} expandMode="compact" />);
    expect(cmdRunning.querySelector("[data-testid='chat-card-running-spinner']")).toBeTruthy();
    expect(cmdRunning.querySelector("[data-testid='wb-dot-spinner']")).toBeTruthy();
    expect(cmdRunning.querySelector(".chat-card__exit")).toBeNull();

    const finishedCmd: ToolCallView = {
      ...runningCmd,
      status: "completed",
      content: [{ type: "command_output", command: "git status", output: "clean", exitCode: 0 }],
    };
    const { container: cmdDone } = render(<ToolCallCard tc={finishedCmd} expandMode="compact" />);
    expect(cmdDone.querySelector("[data-testid='chat-card-running-spinner']")).toBeNull();
    expect(cmdDone.querySelector(".chat-card__exit")?.textContent).toBe("exit 0");

    const runningRead: ToolCallView = {
      toolCallId: "tc-read-spin-1",
      title: "read_file",
      kind: "read_file",
      status: "in_progress",
      rawInput: { path: "src/index.ts" },
      content: [],
    };
    const { container: readRunning } = render(<ToolCallCard tc={runningRead} expandMode="compact" />);
    expect(readRunning.querySelector("[data-testid='chat-card-running-spinner']")).toBeTruthy();

    const finishedRead: ToolCallView = {
      ...runningRead,
      status: "completed",
      content: [{ type: "text", text: "ok" }],
    };
    const { container: readDone } = render(<ToolCallCard tc={finishedRead} expandMode="compact" />);
    expect(readDone.querySelector("[data-testid='chat-card-running-spinner']")).toBeNull();
    expect(readDone.querySelector(".chat-card__exit")).toBeNull();
  });

  it("renders official portal Tooltip on hover instead of native HTML title attribute", () => {
    render(
      <Tooltip content="Inspect element" delayMs={0}>
        <button type="button" aria-label="Inspect element">Icon</button>
      </Tooltip>,
    );

    const btn = screen.getByRole("button", { name: "Inspect element" });
    expect(btn.getAttribute("title")).toBeNull();
    fireEvent.mouseEnter(btn);
    expect(screen.getByRole("tooltip").textContent).toBe("Inspect element");
  });
});
