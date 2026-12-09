// Adapted from Microsoft VS Code src/vs/base/common/lifecycle.ts at
// 3c3f56db86a4034c108ae3642c8a58173d31b1ae.
// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License. See ../LICENSE.txt.

export interface IDisposable {
  dispose(): void;
}

export function isDisposable<E>(thing: E): thing is E & IDisposable {
  return (
    typeof thing === "object" &&
    thing !== null &&
    typeof (thing as unknown as IDisposable).dispose === "function" &&
    (thing as unknown as IDisposable).dispose.length === 0
  );
}

export function dispose<T extends IDisposable>(disposable: T): T;
export function dispose<T extends IDisposable>(disposable: T | undefined): T | undefined;
export function dispose<T extends IDisposable>(disposables: readonly T[]): readonly T[];
export function dispose<T extends IDisposable>(
  arg: T | readonly T[] | undefined,
): T | readonly T[] | undefined {
  if (Array.isArray(arg)) {
    disposeAll(arg);
    return [];
  }
  if (arg) {
    (arg as IDisposable).dispose();
  }
  return arg;
}

export function combinedDisposable(...disposables: IDisposable[]): IDisposable {
  return toDisposable(() => dispose(disposables));
}

export function toDisposable(fn: () => void): IDisposable {
  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      fn();
    },
  };
}

export class DisposableStore implements IDisposable {
  private readonly disposables = new Set<IDisposable>();
  private disposed = false;

  static readonly None = Object.freeze<IDisposable>({ dispose() {} });

  get isDisposed(): boolean {
    return this.disposed;
  }

  add<T extends IDisposable>(disposable: T): T {
    const self: IDisposable = this;
    if (disposable === self) {
      throw new Error("Cannot register a disposable store on itself.");
    }

    if (this.disposed) {
      disposable.dispose();
    } else {
      this.disposables.add(disposable);
    }

    return disposable;
  }

  delete<T extends IDisposable>(disposable: T): void {
    const self: IDisposable = this;
    if (disposable === self) {
      throw new Error("Cannot dispose a disposable store through itself.");
    }

    this.disposables.delete(disposable);
    disposable.dispose();
  }

  deleteAndLeak<T extends IDisposable>(disposable: T): void {
    this.disposables.delete(disposable);
  }

  clear(): void {
    if (this.disposables.size === 0) return;

    const disposables = [...this.disposables];
    this.disposables.clear();
    disposeAll(disposables);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clear();
  }
}

export abstract class Disposable implements IDisposable {
  static readonly None = Object.freeze<IDisposable>({ dispose() {} });

  protected readonly _store = new DisposableStore();

  public dispose(): void {
    this._store.dispose();
  }

  protected _register<T extends IDisposable>(value: T): T {
    if ((value as unknown) === this) {
      throw new Error("Cannot register a disposable on itself!");
    }
    return this._store.add(value);
  }
}

export class MutableDisposable<T extends IDisposable> implements IDisposable {
  private _value?: T;
  private _isDisposed = false;

  get value(): T | undefined {
    return this._isDisposed ? undefined : this._value;
  }

  set value(value: T | undefined) {
    if (this._isDisposed || value === this._value) {
      return;
    }
    this._value?.dispose();
    this._value = value;
  }

  clear(): void {
    this.value = undefined;
  }

  dispose(): void {
    this._isDisposed = true;
    this._value?.dispose();
    this._value = undefined;
  }

  clearAndLeak(): T | undefined {
    const oldValue = this._value;
    this._value = undefined;
    return oldValue;
  }
}

export class DisposableMap<K, V extends IDisposable = IDisposable> implements IDisposable {
  private readonly _store = new Map<K, V>();
  private _isDisposed = false;

  dispose(): void {
    this._isDisposed = true;
    this.clearAndDisposeAll();
  }

  clearAndDisposeAll(): void {
    if (!this._store.size) return;
    try {
      disposeAll([...this._store.values()]);
    } finally {
      this._store.clear();
    }
  }

  has(key: K): boolean {
    return this._store.has(key);
  }

  get(key: K): V | undefined {
    return this._store.get(key);
  }

  set(key: K, value: V): void {
    if (this._isDisposed) return;
    this._store.get(key)?.dispose();
    this._store.set(key, value);
  }

  deleteAndDispose(key: K): void {
    this._store.get(key)?.dispose();
    this._store.delete(key);
  }

  [Symbol.iterator](): IterableIterator<[K, V]> {
    return this._store[Symbol.iterator]();
  }
}

function disposeAll(disposables: readonly IDisposable[]): void {
  const errors: unknown[] = [];

  for (const disposable of disposables) {
    try {
      disposable.dispose();
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(errors, "Encountered errors while disposing of store.");
  }
}
