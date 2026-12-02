/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it, vi } from "vitest";

import { DisposableStore, toDisposable } from "./lifecycle.js";

describe("DisposableStore", () => {
  it("disposes each registered resource once", () => {
    const dispose = vi.fn();
    const resource = toDisposable(dispose);
    const store = new DisposableStore();

    store.add(resource);
    store.add(resource);
    store.dispose();
    store.dispose();

    expect(dispose).toHaveBeenCalledOnce();
    expect(store.isDisposed).toBe(true);
  });

  it("disposes resources added after the store has been disposed", () => {
    const dispose = vi.fn();
    const store = new DisposableStore();
    store.dispose();

    store.add(toDisposable(dispose));

    expect(dispose).toHaveBeenCalledOnce();
  });

  it("continues disposing resources and reports multiple failures", () => {
    const firstError = new Error("first");
    const secondError = new Error("second");
    const laterDispose = vi.fn();
    const store = new DisposableStore();
    store.add(toDisposable(() => { throw firstError; }));
    store.add(toDisposable(() => { throw secondError; }));
    store.add(toDisposable(laterDispose));

    let thrown: unknown;
    try {
      store.dispose();
    } catch (error) {
      thrown = error;
    }

    expect(laterDispose).toHaveBeenCalledOnce();
    expect(thrown).toBeInstanceOf(AggregateError);
    expect(thrown instanceof AggregateError ? thrown.errors : undefined).toEqual([firstError, secondError]);
  });

  it("rethrows a single disposal failure unchanged", () => {
    const error = new Error("dispose failed");
    const store = new DisposableStore();
    store.add(toDisposable(() => { throw error; }));

    expect(() => store.dispose()).toThrow(error);
    expect(store.isDisposed).toBe(true);
  });

  it("can clear and then reuse the store without marking it disposed", () => {
    const firstDispose = vi.fn();
    const secondDispose = vi.fn();
    const store = new DisposableStore();

    store.add(toDisposable(firstDispose));
    store.clear();
    expect(store.isDisposed).toBe(false);
    store.add(toDisposable(secondDispose));
    store.dispose();

    expect(firstDispose).toHaveBeenCalledOnce();
    expect(secondDispose).toHaveBeenCalledOnce();
  });

  it("delete disposes a resource immediately", () => {
    const dispose = vi.fn();
    const resource = { dispose };
    const store = new DisposableStore();
    store.add(resource);

    store.delete(resource);
    store.dispose();

    expect(dispose).toHaveBeenCalledOnce();
  });
});
