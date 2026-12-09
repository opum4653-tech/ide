// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Toast } from "../../components/Toast";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = resolve(HERE, "../../../../../../..");

describe("Toast VS Code notification presentation", () => {
  it("renders compact single-line message with icon-only copy & close buttons and expandable chevron", () => {
    const onCopy = vi.fn();
    const onDismiss = vi.fn();
    const fullMessage =
      "Diagnostic report saved (renderer.freeze). Click Copy Report or Open Logs to inspect.";

    render(
      <Toast
        entries={[
          {
            id: "diag:renderer.freeze",
            kind: "warning",
            message: fullMessage,
            action: { label: "Copy Report", onClick: onCopy },
          },
        ]}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.queryByText("Copy Report")).toBeNull();

    const copyBtn = screen.getByRole("button", { name: "Copy Report" });
    const closeBtn = screen.getByRole("button", { name: `Dismiss notification: ${fullMessage}` });
    const expandBtn = screen.getByRole("button", { name: "Expand notification message" });

    expect(copyBtn.compareDocumentPosition(closeBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(expandBtn.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(expandBtn);
    expect(screen.getByRole("button", { name: "Collapse notification message" }).getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(copyBtn);
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith("diag:renderer.freeze");
  });

  it("clamps message to 1 line collapsed, positions above status bar, and avoids hardcoded colors", () => {
    const css = readFileSync(
      join(ROOT, "src/app/workbench/contrib/primitives/src/styles/Toast.module.css"),
      "utf8",
    );
    expect(css).toContain("bottom: 34px");
    expect(css).toContain("white-space: nowrap");
    expect(css).toContain("text-overflow: ellipsis");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
