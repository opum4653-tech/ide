// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, act, fireEvent, cleanup } from "@testing-library/react";
import { useAutoSaveSetting } from "../useAutoSaveSetting";

function Harness({
  initial,
  onSave,
}: {
  initial: string;
  onSave: (v: string) => void;
}) {
  const binding = useAutoSaveSetting({ value: initial, onSave, delayMs: 500 });
  return (
    <input
      data-testid="auto-input"
      value={binding.value}
      onChange={(e) => binding.onChange(e.target.value)}
      onBlur={binding.onBlur}
      onKeyDown={binding.onKeyDown}
    />
  );
}

describe("useAutoSaveSetting", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("debounces edits for 500ms and auto-saves without manual button", async () => {
    const onSave = vi.fn();
    const { getByTestId } = render(<Harness initial="a" onSave={onSave} />);
    const input = getByTestId("auto-input");

    fireEvent.change(input, { target: { value: "abc" } });
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(500);
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("abc");
  });

  it("flushes immediately on blur before debounce elapses", async () => {
    const onSave = vi.fn();
    const { getByTestId } = render(<Harness initial="" onSave={onSave} />);
    const input = getByTestId("auto-input");

    fireEvent.change(input, { target: { value: "sk-test" } });
    expect(onSave).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.blur(input);
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith("sk-test");
  });
});
