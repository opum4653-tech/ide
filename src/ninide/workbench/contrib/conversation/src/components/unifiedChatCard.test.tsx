// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ToolCallView } from "@ninide/ui-state/session-store";
import { Tooltip } from "@ninide/ui-primitives";
import { ToolCallCard } from "./UnifiedChatCard";

describe("UnifiedChatCard browserAgent & clean streaming rendering", () => {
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
