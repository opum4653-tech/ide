// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RefreshButton } from "../RefreshButton";

describe("RefreshButton", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("starts spinning immediately on click before running a synchronous refresh and finishes after minSpinMs", async () => {
    const onRefresh = vi.fn();
    render(<RefreshButton aria-label="Refresh items" onRefresh={onRefresh} minSpinMs={800} />);

    const btn = screen.getByRole("button", { name: "Refresh items" });
    expect(btn.getAttribute("data-spinning")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("data-spinning")).toBe("true");
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(onRefresh).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(20);
      await Promise.resolve();
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute("data-spinning")).toBe("true");

    await act(async () => {
      vi.advanceTimersByTime(800);
      await Promise.resolve();
    });
    expect(btn.getAttribute("data-spinning")).toBe("false");
  });

  it("keeps spinning until a slow async refresh settles and ignores duplicate clicks", async () => {
    let resolveRefresh!: () => void;
    const onRefresh = vi.fn(
      () => new Promise<void>((resolve) => {
        resolveRefresh = resolve;
      }),
    );

    render(<RefreshButton aria-label="Refresh catalog" onRefresh={onRefresh} minSpinMs={800} />);
    const btn = screen.getByRole("button", { name: "Refresh catalog" });

    fireEvent.click(btn);
    fireEvent.click(btn);
    await act(async () => {
      vi.advanceTimersByTime(20);
      await Promise.resolve();
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });
    expect(btn.getAttribute("data-spinning")).toBe("true");

    await act(async () => {
      resolveRefresh();
      await Promise.resolve();
    });
    expect(btn.getAttribute("data-spinning")).toBe("false");
  });

  it("clears spin cleanly even if onRefresh rejects", async () => {
    const onRefresh = vi.fn(() => Promise.reject(new Error("boom")));
    render(<RefreshButton aria-label="Refresh failing" onRefresh={onRefresh} minSpinMs={400} />);
    const btn = screen.getByRole("button", { name: "Refresh failing" });

    fireEvent.click(btn);
    await act(async () => {
      vi.advanceTimersByTime(450);
      await Promise.resolve();
    });
    expect(btn.getAttribute("data-spinning")).toBe("false");
  });

  it("supports external loading state and labeled button variant", () => {
    render(
      <RefreshButton variant="secondary" loading>
        Refresh All
      </RefreshButton>,
    );
    const btn = screen.getByRole("button", { name: "Refresh All" });
    expect(btn.getAttribute("data-spinning")).toBe("true");
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });
});
