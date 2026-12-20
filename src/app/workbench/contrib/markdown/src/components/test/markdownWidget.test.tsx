// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MarkdownWidget } from "../MarkdownWidget";

afterEach(() => {
  cleanup();
});

describe("MarkdownWidget inline sandbox preview", () => {
  it("renders interactive HTML inside a strict sandboxed iframe without allow-same-origin", () => {
    render(
      <MarkdownWidget
        html='<div class="card"><h3>Product Card</h3><p>$29</p></div>'
        title="Product Card"
        theme="dark"
        inline
      />,
    );

    const wrapper = screen.getByTestId("markdown-widget");
    const iframe = wrapper.querySelector("iframe");
    expect(iframe).toBeTruthy();
    expect(iframe?.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(iframe?.getAttribute("sandbox")).not.toContain("allow-same-origin");
    const srcDoc = iframe?.getAttribute("srcdoc") ?? "";
    expect(srcDoc).toContain('<html class="dark">');
    expect(srcDoc).toContain("Product Card");
  });
});
