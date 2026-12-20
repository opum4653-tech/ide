// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MonacoDiffView } from "../MonacoDiffView";

vi.mock("../MonacoCodePreview", () => ({
  MonacoCodePreview: ({ value }: { value: string }) => <pre data-testid="mock-code-preview">{value}</pre>,
}));

vi.mock("../monacoWorkers", () => ({
  configureMonacoWorkers: vi.fn(),
}));

afterEach(() => {
  cleanup();
});

describe("MonacoDiffView 3-way switcher", () => {
  it("switches cleanly between Diff, Original, and Modified views", async () => {
    const user = userEvent.setup();
    const { getByTestId } = render(
      <MonacoDiffView
        original="const oldVal = 1;"
        modified="const newVal = 2;"
        language="typescript"
        filename="sample.ts"
      />,
    );

    expect(getByTestId("monaco-diff-view")).toBeTruthy();

    await user.click(getByTestId("monaco-diff-tab-original"));
    expect(getByTestId("monaco-diff-original-view").textContent).toContain("const oldVal = 1;");

    await user.click(getByTestId("monaco-diff-tab-modified"));
    expect(getByTestId("monaco-diff-modified-view").textContent).toContain("const newVal = 2;");
  });
});
