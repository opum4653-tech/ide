// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useMessageQueueStore } from "@/stores/messageQueueStore";

import { QueuedMessages } from "../QueuedMessages";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = resolve(HERE, "../../../../../../../..");

describe("QueuedMessages docked collapsible card", () => {
  const sessionId = "sess-queued-ui";

  afterEach(() => {
    cleanup();
    act(() => {
      useMessageQueueStore.getState().clear(sessionId);
    });
  });

  it("starts collapsed as a docked summary bar and expands on toggle click", () => {
    act(() => {
      useMessageQueueStore.getState().enqueue(sessionId, "first pending message");
      useMessageQueueStore.getState().enqueue(sessionId, "second pending message");
    });

    const onSendNow = vi.fn();
    render(<QueuedMessages sessionId={sessionId} onSendNow={onSendNow} />);

    const toggle = screen.getByRole("button", { name: /Queued Messages/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("composer-queued-count").textContent).toBe("2");
    expect(screen.queryByText("first pending message")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const list = screen.getByRole("list", { name: "Queued message items" });
    expect(list.className).toBe("composer-queued__list");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByText("first pending message")).toBeTruthy();
    expect(screen.getByText("second pending message")).toBeTruthy();

    const sendNowButtons = screen.getAllByRole("button", { name: "Send now" });
    fireEvent.click(sendNowButtons[0]);
    expect(onSendNow).toHaveBeenCalledWith("first pending message");
    expect(screen.queryByText("first pending message")).toBeNull();
    expect(screen.getByTestId("composer-queued-count").textContent).toBe("1");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("second pending message")).toBeNull();
  });

  it("preserves attachments on Send now when queued item includes UserContentPart array", () => {
    const parts = [
      { type: "text" as const, text: "check attachment" },
      { type: "image" as const, mediaType: "image/png", data: "YWJj", name: "shot.png" },
    ];
    act(() => {
      useMessageQueueStore.getState().enqueue(sessionId, "check attachment", parts);
    });

    const onSendNow = vi.fn();
    render(<QueuedMessages sessionId={sessionId} onSendNow={onSendNow} />);

    fireEvent.click(screen.getByRole("button", { name: /Queued Messages/i }));
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));

    expect(onSendNow).toHaveBeenCalledWith("check attachment", parts);
  });

  it("keeps docked 3-corner card layout and token-only colors in composer.css", () => {
    const composerCss = readFileSync(
      join(ROOT, "src/app/workbench/browser/styles/composer.css"),
      "utf8",
    ).replace(/\r\n/g, "\n");
    const queuedSlice = composerCss.slice(composerCss.indexOf(".composer-queued {"));

    expect(queuedSlice).toContain("width: calc(100% - 28px);");
    expect(queuedSlice).toContain("margin: 0 auto -12px;");
    expect(queuedSlice).toContain("border-bottom: 0;");
    expect(queuedSlice).toContain(".composer-queued:has(+ .file-changes-composer-bar)");
    expect(queuedSlice).toContain("border: 0;\n  border-radius: 0;\n  background: transparent;");
    expect(queuedSlice).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
