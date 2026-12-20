// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReadingIndicator } from "../ReadingIndicator";

describe("ReadingIndicator", () => {
  it("renders open book SVG with turning page elements and accessible status role", () => {
    render(<ReadingIndicator size={15} label="Reading files" />);

    const root = screen.getByTestId("wb-reading-indicator");
    expect(root.getAttribute("role")).toBe("status");
    expect(root.getAttribute("aria-label")).toBe("Reading files");
    expect(root.style.width).toBe("15px");
    expect(root.style.height).toBe("15px");

    const pages = screen.getAllByTestId("wb-reading-indicator-page");
    expect(pages.length).toBe(2);
  });
});
