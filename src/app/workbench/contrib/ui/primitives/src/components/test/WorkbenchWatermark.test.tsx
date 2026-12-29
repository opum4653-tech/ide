// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { product } from "@app/product";
import {
  resolveDefaultWatermarkEntries,
  resolveWatermarkBrandLabel,
  WorkbenchWatermark,
} from "../../controller";

afterEach(() => {
  cleanup();
});

describe("WorkbenchWatermark (@app/primitives)", () => {
  it("resolves brand metadata from @app/product and renders monochrome watermark with shortcuts", () => {
    expect(resolveWatermarkBrandLabel()).toBe(product.nameShort);
    expect(resolveDefaultWatermarkEntries("editor").length).toBeGreaterThanOrEqual(2);

    render(
      <WorkbenchWatermark
        surface="editor"
        title="No editor open"
        subtitle="Open a file or search the workspace"
        showShortcuts
      />,
    );

    const root = screen.getByTestId("wb-watermark");
    expect(root.getAttribute("data-watermark-surface")).toBe("editor");
    expect(root.textContent).toContain(product.nameShort);
    expect(root.textContent).toContain("Show All Commands");
    expect(root.textContent).toContain("Toggle Terminal");
  });

  it("supports compact and non-interactive backdrop modes across sidebars and startup surfaces", () => {
    render(<WorkbenchWatermark surface="startup" compact backdrop />);
    const root = screen.getByTestId("wb-watermark");
    expect(root.getAttribute("data-watermark-surface")).toBe("startup");
    expect(root.getAttribute("aria-hidden")).toBe("true");
  });
});
