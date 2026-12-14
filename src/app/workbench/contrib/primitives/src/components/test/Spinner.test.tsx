// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Spinner } from "../Spinner";

describe("Spinner (four-dot progress indicator)", () => {
  afterEach(() => cleanup());

  it("renders a 2x2 four-dot animated SVG matrix with accessible status attributes", () => {
    render(<Spinner size={14} label="Agent running" />);
    const el = screen.getByTestId("wb-dot-spinner");
    expect(el.getAttribute("role")).toBe("status");
    expect(el.getAttribute("aria-label")).toBe("Agent running");
    const circles = el.querySelectorAll("circle");
    expect(circles.length).toBe(4);
  });
});
