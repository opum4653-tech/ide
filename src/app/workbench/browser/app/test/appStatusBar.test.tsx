// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppStatusBar } from "../AppStatusBar";

vi.mock("../slotBridge", () => ({
  useSlotComponent: (_slot: string, fallback: unknown) => fallback,
}));

afterEach(cleanup);

describe("AppStatusBar", () => {
  it("renders nothing when execution scope moved out of the footer", () => {
    const { container } = render(<AppStatusBar runtime={{} as never} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByText("Full Access")).toBeNull();
    expect(screen.queryByTestId("status-bar")).toBeNull();
  });
});
