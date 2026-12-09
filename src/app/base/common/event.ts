/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/base/common/event.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See ../LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore, toDisposable, type IDisposable } from "./lifecycle.js";

export interface Event<T> {
  (listener: (e: T) => unknown, thisArgs?: unknown, disposables?: IDisposable[] | DisposableStore): IDisposable;
}

export namespace Event {
  export const None: Event<never> = () => DisposableStore.None;

  export function map<I, O>(
    event: Event<I>,
    mapFn: (i: I) => O,
    disposable?: DisposableStore,
  ): Event<O> {
    return (listener, thisArgs, disposables) => {
      const sub = event((i) => listener.call(thisArgs, mapFn(i)), undefined, disposables);
      return disposable ? disposable.add(sub) : sub;
    };
  }

  export function filter<T>(
    event: Event<T>,
    filterFn: (e: T) => boolean,
    disposable?: DisposableStore,
  ): Event<T> {
    return (listener, thisArgs, disposables) => {
      const sub = event(
        (e) => {
          if (filterFn(e)) {
            listener.call(thisArgs, e);
          }
        },
        undefined,
        disposables,
      );
      return disposable ? disposable.add(sub) : sub;
    };
  }

  export function any<T>(...events: Event<T>[]): Event<T> {
    return (listener, thisArgs, disposables) => {
      const store = new DisposableStore();
      for (const ev of events) {
        store.add(ev((e) => listener.call(thisArgs, e)));
      }
      if (disposables instanceof DisposableStore) {
        disposables.add(store);
      } else if (Array.isArray(disposables)) {
        disposables.push(store);
      }
      return store;
    };
  }

  export function runAndSubscribe<T>(
    event: Event<T>,
    handler: (e: T | undefined) => unknown,
  ): IDisposable {
    handler(undefined);
    return event((e) => handler(e));
  }
}

export interface EmitterOptions {
  onWillAddFirstListener?: () => void;
  onDidRemoveLastListener?: () => void;
}

export class Emitter<T = void> implements IDisposable {
  private readonly _listeners = new Set<(e: T) => unknown>();
  private _disposed = false;
  private _event?: Event<T>;

  constructor(private readonly _options?: EmitterOptions) {}

  get event(): Event<T> {
    if (!this._event) {
      this._event = (listener, thisArgs, disposables) => {
        if (this._disposed) {
          return DisposableStore.None;
        }
        const bound = thisArgs ? listener.bind(thisArgs) : listener;
        const first = this._listeners.size === 0;
        this._listeners.add(bound);
        if (first) {
          this._options?.onWillAddFirstListener?.();
        }
        const sub = toDisposable(() => {
          if (this._listeners.delete(bound) && this._listeners.size === 0) {
            this._options?.onDidRemoveLastListener?.();
          }
        });
        if (disposables instanceof DisposableStore) {
          disposables.add(sub);
        } else if (Array.isArray(disposables)) {
          disposables.push(sub);
        }
        return sub;
      };
    }
    return this._event;
  }

  fire(event: T): void {
    if (this._disposed || this._listeners.size === 0) {
      return;
    }
    for (const listener of [...this._listeners]) {
      try {
        listener(event);
      } catch (err) {
        console.error(err);
      }
    }
  }

  dispose(): void {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    const hadListeners = this._listeners.size > 0;
    this._listeners.clear();
    if (hadListeners) {
      this._options?.onDidRemoveLastListener?.();
    }
  }
}
