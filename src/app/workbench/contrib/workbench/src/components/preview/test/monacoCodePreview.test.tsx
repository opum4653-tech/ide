// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { render, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const revealRangeInCenterMock = vi.fn();
const revealLineInCenterMock = vi.fn();
const setSelectionMock = vi.fn();
const setPositionMock = vi.fn();
const focusMock = vi.fn();
const getValueMock = vi.fn(() => "");
const setValueMock = vi.fn();
const layoutMock = vi.fn();
const disposeMock = vi.fn();
const decorationsSetMock = vi.fn();
const decorationsClearMock = vi.fn();

class MockRange {
  constructor(
    public startLineNumber: number,
    public startColumn: number,
    public endLineNumber: number,
    public endColumn: number,
  ) {}
}

const mockModel = {
  getLineCount: vi.fn(() => 500),
  getLineMaxColumn: vi.fn((_line: number) => 40),
  getLanguageId: vi.fn(() => "typescript"),
  dispose: vi.fn(),
};

const mockEditorInstance = {
  revealRangeInCenter: revealRangeInCenterMock,
  revealLineInCenter: revealLineInCenterMock,
  setSelection: setSelectionMock,
  setPosition: setPositionMock,
  focus: focusMock,
  getValue: getValueMock,
  setValue: setValueMock,
  getModel: vi.fn(() => mockModel),
  onDidChangeModelContent: vi.fn(() => ({ dispose: vi.fn() })),
  onDidChangeCursorSelection: vi.fn(() => ({ dispose: vi.fn() })),
  addCommand: vi.fn(),
  addAction: vi.fn(),
  createDecorationsCollection: vi.fn(() => ({
    set: decorationsSetMock,
    clear: decorationsClearMock,
  })),
  layout: layoutMock,
  dispose: disposeMock,
};

vi.mock("../monacoWorkers", () => ({
  configureMonacoWorkers: vi.fn(),
}));

vi.mock("monaco-editor", () => ({
  Range: MockRange,
  KeyMod: { CtrlCmd: 2048 },
  KeyCode: { KeyS: 49 },
  editor: {
    ScrollType: { Smooth: 0, Immediate: 1 },
    TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 },
    create: vi.fn(() => mockEditorInstance),
    defineTheme: vi.fn(),
    setTheme: vi.fn(),
    setModelLanguage: vi.fn(),
  },
}));

import { MonacoCodePreview } from "../MonacoCodePreview";

describe("MonacoCodePreview official line range selection", () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    getValueMock.mockReturnValue("");
  });

  it("reveals and selects initialLine..initialEndLine via monaco.Range and updates on selectionNonce", async () => {
    const sample = Array.from({ length: 500 }, (_, i) => `const line${i + 1} = ${i + 1};`).join("\n");
    getValueMock.mockReturnValue(sample);

    const { rerender } = render(
      <MonacoCodePreview
        value={sample}
        language="typescript"
        initialLine={415}
        initialEndLine={490}
        selectionNonce={1}
      />,
    );

    await waitFor(() => {
      expect(setSelectionMock).toHaveBeenCalled();
    });

    const firstSelection = setSelectionMock.mock.calls.at(-1)?.[0] as MockRange;
    expect(firstSelection).toMatchObject({
      startLineNumber: 415,
      startColumn: 1,
      endLineNumber: 490,
      endColumn: 40,
    });
    expect(revealRangeInCenterMock.mock.calls.at(-1)?.[0]).toMatchObject({
      startLineNumber: 415,
      endLineNumber: 490,
    });

    rerender(
      <MonacoCodePreview
        value={sample}
        language="typescript"
        initialLine={10}
        initialEndLine={25}
        selectionNonce={2}
      />,
    );

    await waitFor(() => {
      expect(setSelectionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          startLineNumber: 10,
          startColumn: 1,
          endLineNumber: 25,
          endColumn: 40,
        }),
      );
    });
  });

  it("applies green added and red deleted pending AI diff decorations and clears them when resolved", async () => {
    const sample = "line1\nline2\nline3\nline4";
    getValueMock.mockReturnValue(sample);

    const { rerender } = render(
      <MonacoCodePreview
        value={sample}
        language="python"
        addedLines={[2, 3]}
        deletedAfterLines={[1]}
      />,
    );

    await waitFor(() => {
      expect(decorationsSetMock).toHaveBeenCalled();
    });

    const firstBatch = decorationsSetMock.mock.calls.at(-1)?.[0] as Array<{
      range: MockRange;
      options: { className?: string; linesDecorationsClassName?: string };
    }>;
    expect(firstBatch).toHaveLength(3);
    expect(firstBatch.some((d) => d.range.startLineNumber === 2 && d.options.className === "wb-monaco-diff-add-line")).toBe(true);
    expect(firstBatch.some((d) => d.range.startLineNumber === 1 && d.options.linesDecorationsClassName === "wb-monaco-diff-del-gutter")).toBe(true);

    rerender(
      <MonacoCodePreview
        value={sample}
        language="python"
        addedLines={[]}
        deletedAfterLines={[]}
      />,
    );

    await waitFor(() => {
      expect(decorationsSetMock.mock.calls.at(-1)?.[0]).toEqual([]);
    });
  });
});
