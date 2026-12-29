/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/base/common/cancellation.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See ../LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { CancellationError } from './errors.js';
import { Emitter, Event } from './event.js';
import { DisposableStore, type IDisposable, toDisposable } from './lifecycle.js';

export interface CancellationToken {

	/**
	 * A flag signalling is cancellation has been requested.
	 */
	readonly isCancellationRequested: boolean;

	/**
	 * An event which fires when cancellation is requested. This event
	 * only ever fires `once` as cancellation can only happen once. Listeners
	 * that are registered after cancellation will be called (next event loop run),
	 * but also only once.
	 *
	 * @event
	 */
	readonly onCancellationRequested: (listener: (e: void) => unknown, thisArgs?: unknown, disposables?: IDisposable[]) => IDisposable;
}

const shortcutEvent: Event<void> = Object.freeze(function (callback: (e: void) => unknown, context?: unknown): IDisposable {
	const handle = setTimeout(callback.bind(context), 0);
	return { dispose() { clearTimeout(handle); } };
});

export namespace CancellationToken {

	export function isCancellationToken(thing: unknown): thing is CancellationToken {
		if (thing === CancellationToken.None || thing === CancellationToken.Cancelled) {
			return true;
		}
		if (thing instanceof MutableToken) {
			return true;
		}
		if (!thing || typeof thing !== 'object') {
			return false;
		}
		return typeof (thing as CancellationToken).isCancellationRequested === 'boolean'
			&& typeof (thing as CancellationToken).onCancellationRequested === 'function';
	}

	export const None = Object.freeze<CancellationToken>({
		isCancellationRequested: false,
		onCancellationRequested: Event.None
	});

	export const Cancelled = Object.freeze<CancellationToken>({
		isCancellationRequested: true,
		onCancellationRequested: shortcutEvent
	});

	export function throwIfCanceled(token: CancellationToken): void {
		if (token.isCancellationRequested) {
			throw new CancellationError();
		}
	}

	export function any(tokens: readonly CancellationToken[], lifetime: DisposableStore): CancellationToken {
		if (tokens.some(token => token.isCancellationRequested)) {
			return Cancelled;
		}
		const active = [...new Set(tokens.filter(token => token !== None))];
		if (active.length < 2) {
			return active[0] ?? None;
		}
		const source = new CancellationTokenSource();
		lifetime.add(toDisposable(() => {
			if (!source.token.isCancellationRequested) {
				source.dispose();
			}
		}));
		const listeners = lifetime.add(new DisposableStore());
		for (const token of active) {
			listeners.add(token.onCancellationRequested(() => {
				listeners.dispose();
				source.cancel();
			}));
		}
		return source.token;
	}

	export function fromAbortSignal(signal: AbortSignal, lifetime: DisposableStore): CancellationToken {
		if (signal.aborted) {
			return CancellationToken.Cancelled;
		}
		const token = lifetime.add(new MutableToken());
		const onAbort = () => token.cancel();
		signal.addEventListener('abort', onAbort, { once: true });
		lifetime.add(toDisposable(() => signal.removeEventListener('abort', onAbort)));
		return token;
	}

	export const toAbortSignal = (token: CancellationToken, lifetime: DisposableStore): AbortSignal => {
		if (token === CancellationToken.None) {
			return new AbortController().signal;
		}
		if (token.isCancellationRequested) {
			return AbortSignal.abort(new CancellationError());
		}
		const controller = new AbortController();
		lifetime.add(token.onCancellationRequested(() => controller.abort(new CancellationError())));
		return controller.signal;
	};
}

class MutableToken implements CancellationToken {

	private _isCancelled: boolean = false;
	private _emitter: Emitter<void> | null = null;

	public cancel() {
		if (!this._isCancelled) {
			this._isCancelled = true;
			if (this._emitter) {
				this._emitter.fire(undefined);
				this.dispose();
			}
		}
	}

	get isCancellationRequested(): boolean {
		return this._isCancelled;
	}

	get onCancellationRequested(): Event<void> {
		if (this._isCancelled) {
			return shortcutEvent;
		}
		if (!this._emitter) {
			this._emitter = new Emitter<void>();
		}
		return this._emitter.event;
	}

	public dispose(): void {
		if (this._emitter) {
			this._emitter.dispose();
			this._emitter = null;
		}
	}
}

export class CancellationTokenSource {

	private _token?: CancellationToken = undefined;
	private _parentListener?: IDisposable = undefined;

	constructor(parent?: CancellationToken) {
		this._parentListener = parent && parent.onCancellationRequested(this.cancel, this);
	}

	get token(): CancellationToken {
		if (!this._token) {
			this._token = new MutableToken();
		}
		return this._token;
	}

	cancel(): void {
		if (!this._token) {
			this._token = CancellationToken.Cancelled;
		} else if (this._token instanceof MutableToken) {
			this._token.cancel();
		}
	}

	dispose(cancel: boolean = false): void {
		if (cancel) {
			this.cancel();
		}
		this._parentListener?.dispose();
		if (!this._token) {
			this._token = CancellationToken.None;
		} else if (this._token instanceof MutableToken) {
			this._token.dispose();
		}
	}
}
