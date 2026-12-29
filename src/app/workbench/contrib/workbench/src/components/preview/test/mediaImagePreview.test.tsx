// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MediaImagePreview } from "../MediaImagePreview";

afterEach(() => {
  cleanup();
});

describe("MediaImagePreview (VS Code media-preview behavior)", () => {
  it("starts in scale-to-fit with no custom toolbar, jumps to 100% when scaled down, pixelates at >=200%, and resets on double-click", () => {
    const { container } = render(
      <MediaImagePreview
        src="data:image/png;base64,iVBORw0KGgo="
        filename="screen.png"
      />,
    );

    expect(container.querySelector(".vscode-image-preview__bar")).toBeNull();
    const root = container.querySelector(".vscode-image-preview")!;
    const img = screen.getByRole("img", { name: "screen.png" }) as HTMLImageElement;
    Object.defineProperty(img, "naturalWidth", { value: 1000, configurable: true });
    Object.defineProperty(img, "naturalHeight", { value: 500, configurable: true });
    img.getBoundingClientRect = () => ({
      width: 400,
      height: 200,
      top: 0,
      left: 0,
      right: 400,
      bottom: 200,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.load(img);

    expect(root.getAttribute("data-scale-mode")).toBe("fit");

    // Clicking a scaled-down image jumps directly to 100% (actual size), not +2%.
    fireEvent.click(img);
    expect(root.getAttribute("data-scale-mode")).toBe("zoom");
    expect(root.getAttribute("data-scale-value")).toBe("1");

    // Next clicks step 1 -> 1.5 -> 2 (pixelated).
    fireEvent.click(img);
    expect(root.getAttribute("data-scale-value")).toBe("1.5");
    fireEvent.click(img);
    expect(root.getAttribute("data-scale-value")).toBe("2");
    expect(img.className).toContain("vscode-image-preview__img--pixelated");

    // Alt+click zooms back out.
    fireEvent.click(img, { altKey: true });
    expect(root.getAttribute("data-scale-value")).toBe("1.5");
    expect(img.className).not.toContain("vscode-image-preview__img--pixelated");

    // Double-click resets to scale-to-fit.
    fireEvent.doubleClick(img);
    expect(root.getAttribute("data-scale-mode")).toBe("fit");
  });
});
