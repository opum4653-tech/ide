// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ToolCallView } from "@ninide/ui-state/session-store";
import { useSessionStore } from "@ninide/ui-state/session-store";
import { useFileReviewStore } from "@ninide/ui-state/file-review-store";
import { InlineDiffCard } from "./InlineDiffCard";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../../../../..");

describe("InlineDiffCard UX & overlay scrollbars", () => {
  it("renders icon-only expand footer without verbose 'Show N more lines' text and toggles all lines", () => {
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
          },
        },
      ],
    };

    render(<InlineDiffCard tc={tc} />);

    expect(screen.queryByText(/more lines/i)).toBeNull();
    const toggleBtn = screen.getByRole("button", { name: "Show 10 more lines" });
    expect(toggleBtn.textContent).toBe("");
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggleBtn);
    expect(screen.getByRole("button", { name: "Show fewer lines" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("const row24 = 24;")).toBeTruthy();
  });

  it("enforces hover-only expand footer and global 6px slider scrollbars without native arrow buttons", () => {
    const toolCallCss = readFileSync(join(ROOT, "src/ninide/workbench/browser/styles/toolCall.css"), "utf8");
    const scrollbarsCss = readFileSync(join(ROOT, "src/ninide/workbench/browser/styles/scrollbars.css"), "utf8");
    const dropdownCss = readFileSync(join(ROOT, "src/ninide/workbench/browser/styles/dropdown.css"), "utf8");

    expect(toolCallCss).toContain(".inline-diff-card:hover .inline-diff-card__expand-footer");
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
    expect(screen.getByText("Reverted")).toBeTruthy();
  });
});
