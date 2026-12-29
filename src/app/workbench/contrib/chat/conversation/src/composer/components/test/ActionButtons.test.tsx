// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ActionButtons } from "../ActionButtons";

afterEach(() => {
  cleanup();
});

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = process.cwd();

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

  it("renders official Spinner on Send and Stop buttons only when sending or stopping", () => {
    const { rerender } = render(
      <ActionButtons
        streaming={false}
        sending={true}
        apiReady={true}
        text=""
        attachmentCount={0}
        listening={false}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const sendingBtn = screen.getByTestId("composer-sending-spinner");
    expect((sendingBtn as HTMLButtonElement).disabled).toBe(true);
    expect(sendingBtn.getAttribute("aria-label")).toBe("Sending");

    rerender(
      <ActionButtons
        streaming={true}
        stopping={true}
        apiReady={true}
        text=""
        attachmentCount={0}
        listening={false}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const stopBtn = screen.getByTestId("composer-stop-button");
    expect((stopBtn as HTMLButtonElement).disabled).toBe(true);
    expect(stopBtn.getAttribute("aria-label")).toBe("Stopping generation");

    rerender(
      <ActionButtons
        streaming={true}
        apiReady={true}
        text=""
        attachmentCount={0}
        listening={false}
        onSend={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const stopIcon = screen.getByTestId("composer-stop-button").querySelector("svg");
    expect(stopIcon?.getAttribute("fill")).toBe("currentColor");
    const sidebarCss = readFileSync(
      join(ROOT, "src/app/workbench/browser/styles/sidebarMenus.css"),
      "utf8",
    );
    const stopCss = sidebarCss.slice(
      sidebarCss.indexOf(".wb-composer__send--stop {"),
      sidebarCss.indexOf(".wb-composer__send--enqueue {"),
    );
    expect(stopCss).toContain("var(--wb-button-primary-bg)");
    expect(stopCss).toContain("var(--wb-button-primary-fg)");
    expect(stopCss).toContain(".wb-composer__send--stop svg *");
    expect(stopCss).toContain("fill: currentColor");
  });

  it("uses token-driven circular enqueue styling and compact footer label typography", () => {
    const proseCss = readFileSync(join(ROOT, "src/app/workbench/browser/styles/prose.css"), "utf8");
    const sidebarMenusCss = readFileSync(
      join(ROOT, "src/app/workbench/browser/styles/sidebarMenus.css"),
      "utf8",
    );
    const homeCss = readFileSync(join(ROOT, "src/app/workbench/browser/styles/home.css"), "utf8").replace(/\r\n/g, "\n");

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

    const globalsCss = readFileSync(join(ROOT, "src/app/workbench/browser/styles/globals.css"), "utf8");
    const chatShellCss = readFileSync(join(ROOT, "src/app/workbench/browser/styles/chatShell.css"), "utf8");
    expect(globalsCss).toContain("--wb-composer-btn-size: 28px;");
    expect(globalsCss).toContain("--wb-composer-icon-primary: 15px;");
    expect(chatShellCss).toContain("overflow: auto;");
    expect(proseCss).toContain("--bgColor-default: transparent;");
    expect(proseCss).not.toContain("background: #fff;");
  });
});
