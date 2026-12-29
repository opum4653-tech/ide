// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(async () => undefined),
}));

vi.mock("@app/platform/electronApi", () => ({
  invoke: invokeMock,
}));

import { ComposerLinkPopover, type ActiveComposerLink } from "../ComposerLinkPopover";

const sampleLink: ActiveComposerLink = {
  href: "https://github.com/microsoft/vscode",
  text: "https://github.com/microsoft/vscode",
  from: 1,
  to: 36,
  rect: { left: 100, top: 200, width: 240, height: 20 },
};

describe("ComposerLinkPopover", () => {
  beforeEach(() => {
    invokeMock.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders Open link, Edit text, and Edit link and opens valid URLs externally", () => {
    const onClose = vi.fn();
    render(
      <ComposerLinkPopover
        link={sampleLink}
        onClose={onClose}
        onUpdateText={vi.fn()}
        onUpdateHref={vi.fn()}
      />,
    );

    expect(screen.getByTestId("composer-link-open").textContent).toContain("Open link");
    expect(screen.getByTestId("composer-link-edit-text").textContent).toContain("Edit text");
    expect(screen.getByTestId("composer-link-edit-href").textContent).toContain("Edit link");

    fireEvent.click(screen.getByTestId("composer-link-open"));
    expect(invokeMock).toHaveBeenCalledWith("shell:open-external", {
      url: "https://github.com/microsoft/vscode",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("supports Edit text while preserving href", () => {
    const onUpdateText = vi.fn();
    const onClose = vi.fn();
    render(
      <ComposerLinkPopover
        link={sampleLink}
        onClose={onClose}
        onUpdateText={onUpdateText}
        onUpdateHref={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId("composer-link-edit-text"));
    const input = screen.getByTestId("composer-link-text-input");
    fireEvent.change(input, { target: { value: "VS Code Repo" } });
    fireEvent.click(screen.getByTestId("composer-link-save"));

    expect(onUpdateText).toHaveBeenCalledWith(sampleLink, "VS Code Repo");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("validates URL on Edit link and rejects unsafe schemes", () => {
    const onUpdateHref = vi.fn();
    const onClose = vi.fn();
    render(
      <ComposerLinkPopover
        link={sampleLink}
        onClose={onClose}
        onUpdateText={vi.fn()}
        onUpdateHref={onUpdateHref}
      />,
    );

    fireEvent.click(screen.getByTestId("composer-link-edit-href"));
    const input = screen.getByTestId("composer-link-href-input");
    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(screen.getByTestId("composer-link-save"));

    expect(onUpdateHref).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("valid http:// or https://");

    fireEvent.change(input, { target: { value: "https://code.visualstudio.com" } });
    fireEvent.click(screen.getByTestId("composer-link-save"));

    expect(onUpdateHref).toHaveBeenCalledWith(sampleLink, "https://code.visualstudio.com/");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
