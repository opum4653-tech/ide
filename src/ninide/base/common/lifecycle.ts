// Adapted from Microsoft VS Code src/vs/base/common/lifecycle.ts at
// b2468ac8db8fbac4fcead2df0ebbdc9b2b5b0d02.
// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License. See ../LICENSE.txt.

export interface IDisposable {
  dispose(): void;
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
