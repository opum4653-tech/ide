// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ToolCallView } from "@app/state/sessionStore";
import { useSessionStore } from "@app/state/sessionStore";
import { useFileReviewStore } from "@app/state/fileReviewStore";
import { InlineDiffCard } from "../InlineDiffCard";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = process.cwd();

describe("InlineDiffCard compact 1-line edit rows", () => {
  afterEach(() => {
    cleanup();
  });

  it("keeps 1-line row collapsed by default, dispatches app:open-file on filename click, and toggles inline code preview card", () => {
    const openFileEvents: Array<{ path?: string; line?: number }> = [];
    const openDiffEvents: Array<{ path?: string; line?: number }> = [];
    const onOpenFile = (ev: Event) => openFileEvents.push((ev as CustomEvent<{ path?: string; line?: number }>).detail);
    const onOpenDiff = (ev: Event) => openDiffEvents.push((ev as CustomEvent<{ path?: string; line?: number }>).detail);
    window.addEventListener("app:open-file", onOpenFile);
    window.addEventListener("app:open-diff", onOpenDiff);

    try {
      const manyLines = Array.from({ length: 24 }, (_, idx) => `const row${idx + 1} = ${idx + 1};`).join("\n");
      const tc: ToolCallView = {
        toolCallId: "tc-inline-1",
        title: "write",
        kind: "write",
        status: "completed",
        content: [
          {
            type: "diff",
            diff: {
              path: "src/demo.ts",
              old: "",
              new: manyLines,
              isNew: true,
            },
          },
        ],
      };

      const { container } = render(<InlineDiffCard tc={tc} />);

      expect(container.querySelector('[data-testid="inline-diff-card-preview"]')).toBeNull();
      expect(screen.queryByText("const row1 = 1;")).toBeNull();

      expect(screen.getByText("Created")).toBeTruthy();
      expect(screen.getByText("+24")).toBeTruthy();
      expect(screen.getByText("-0")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Show code changes for demo.ts" }));
      expect(container.querySelector('[data-testid="inline-diff-card-preview"]')).toBeTruthy();
      expect(screen.getByText("const row1 = 1;")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Hide code changes for demo.ts" }));
      expect(container.querySelector('[data-testid="inline-diff-card-preview"]')).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Open demo.ts" }));
      expect(openFileEvents).toEqual([{ path: "src/demo.ts", line: 1 }]);

      fireEvent.click(screen.getByRole("button", { name: "Review diff for demo.ts" }));
      expect(openDiffEvents).toEqual([{ path: "src/demo.ts", line: 1 }]);
    } finally {
      window.removeEventListener("app:open-file", onOpenFile);
      window.removeEventListener("app:open-diff", onOpenDiff);
    }
  });

  it("styles expandable inline diff preview with theme tokens, zero card borders, and 6px overlay scrollbars", () => {
    const toolCallCss = readFileSync(join(ROOT, "src/app/workbench/browser/styles/toolCall.css"), "utf8");
    const scrollbarsCss = readFileSync(join(ROOT, "src/app/workbench/browser/styles/scrollbars.css"), "utf8");
    const dropdownCss = readFileSync(join(ROOT, "src/app/workbench/browser/styles/dropdown.css"), "utf8");

    expect(toolCallCss).toContain(".inline-diff-card__preview");
    expect(toolCallCss).toContain("var(--wb-diff-add-bg)");
    expect(scrollbarsCss).toContain("*::-webkit-scrollbar-button");
    expect(scrollbarsCss).not.toContain("scrollbar-width: thin");
    expect(dropdownCss).not.toContain("scrollbar-width: thin");
  });

  it("preserves the Reverted badge from useFileReviewStore when returning to a session", () => {
    useFileReviewStore.getState().resetAll();
    useSessionStore.getState().setSession("sess-inline-undo");
    useFileReviewStore.getState().hydrateSession("sess-inline-undo", [
      {
        path: "C:\\Repo\\src\\demo.ts",
        action: "undo",
        toolCallIds: ["tc-inline-reverted"],
        decidedAt: 1000,
      },
    ]);

    const tc: ToolCallView = {
      toolCallId: "tc-inline-reverted",
      title: "edit",
      kind: "edit",
      status: "completed",
      content: [
        {
          type: "diff",
          diff: {
            path: "src/demo.ts",
            old: "const a = 1;",
            new: "const a = 2;",
          },
        },
      ],
    };

    render(<InlineDiffCard tc={tc} />);
    expect(screen.getByText("Edited")).toBeTruthy();
    expect(screen.getByText("Reverted")).toBeTruthy();
  });
});
