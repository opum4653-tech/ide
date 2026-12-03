// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ActionButtons } from "./ActionButtons";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../../../../../..");

describe("Composer ActionButtons & footer option styling", () => {
  it("renders circular icon-only enqueue control when streaming with non-empty text", () => {
    const onEnqueue = vi.fn();
    render(
      <ActionButtons
        streaming={true}
        apiReady={true}
        text="next prompt"
        attachmentCount={0}
        listening={false}
        onEnqueue={onEnqueue}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const enqueueBtn = screen.getByRole("button", { name: "Add to queue" });
    expect(enqueueBtn.className).toContain("wb-composer__send--enqueue");
    expect(enqueueBtn.textContent?.trim()).toBe("");
    expect(enqueueBtn.querySelector("svg")).toBeTruthy();

    fireEvent.click(enqueueBtn);
    expect(onEnqueue).toHaveBeenCalledWith("next prompt");
  });

  it("uses token-driven circular enqueue styling and compact footer label typography", () => {
    const proseCss = readFileSync(join(ROOT, "src/ninide/workbench/browser/styles/prose.css"), "utf8");
    const sidebarMenusCss = readFileSync(
      join(ROOT, "src/ninide/workbench/browser/styles/sidebarMenus.css"),
      "utf8",
    );
    const homeCss = readFileSync(join(ROOT, "src/ninide/workbench/browser/styles/home.css"), "utf8").replace(/\r\n/g, "\n");

    expect(proseCss).not.toContain(".wb-composer__send--enqueue");

    const enqueueBlock = sidebarMenusCss.slice(
      sidebarMenusCss.indexOf(".wb-composer__send--enqueue {"),
      sidebarMenusCss.indexOf(".wb-composer__add svg"),
    );
    expect(enqueueBlock).toContain("var(--wb-bg-tertiary)");
    expect(enqueueBlock).not.toContain("--wb-button-primary-bg");
    expect(enqueueBlock).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);

    expect(sidebarMenusCss).toContain(".wb-composer__footer .model-selector__trigger");
    expect(sidebarMenusCss).toContain("font-size: var(--wb-font-size-xs, 11px);");
    expect(homeCss).toContain(".model-selector__trigger {\n  height: 24px;\n  font-size: var(--wb-font-size-xs, 11px);");
  });
});
