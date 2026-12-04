/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { NinIDEService, type Context } from "@ninide/cordis";
import type {
	DeepSeekConnectionDispatchContext,
	DeepSeekConnectionHandler,
	DeepSeekConnectionHandlerOptions,
	DeepSeekConnectionRoute,
} from "./deepseekTypes";

function assertConnectionChannel(channel: string): void {
	if (!/^\/[A-Za-z0-9._~-]+$/.test(channel) || channel === "/api") {
		throw new Error(`dsh-client-connection: invalid or reserved channel ${JSON.stringify(channel)}`);
	}
}

function authorityAllowed(route: DeepSeekConnectionRoute, request: DeepSeekConnectionDispatchContext): boolean {
	return route.options.authority === "trusted-host" || request.authority === "loopback";
}

function wrapEffectDisposer(effect: unknown): () => Promise<void> {
	return async () => {
		if (typeof effect === "function") effect();
		else if (effect && typeof effect === "object" && "dispose" in effect && typeof (effect as { dispose?: unknown }).dispose === "function") {
			(effect as { dispose: () => void }).dispose();
		}
	};
}

export class DeepSeekHostConnectionService extends NinIDEService {
	static override provide = "connection";

	private readonly routes = new Map<string, DeepSeekConnectionRoute>();
	private sharedInterceptor: DeepSeekConnectionRoute | undefined;

	readonly rpc = {
		handle: (
			channel: string,
			handler: DeepSeekConnectionHandler,
			options: DeepSeekConnectionHandlerOptions,
		): (() => Promise<void>) => {
			assertConnectionChannel(channel);
			if (typeof handler !== "function") throw new Error("dsh-client-connection: handler must be a function");
			if (this.routes.has(channel)) throw new Error(`dsh-client-connection: channel is already registered: ${channel}`);
			const route: DeepSeekConnectionRoute = { channel, match: () => true, handler, options };
			const effect = this.ctx.effect(() => {
				this.routes.set(channel, route);
				return () => { if (this.routes.get(channel) === route) this.routes.delete(channel); };
			}, `dsh-client-connection: ${channel} rpc channel`) as unknown;
			return wrapEffectDisposer(effect);
		},
		intercept: (
			channel: "/api",
			matches: (endpoint: string) => boolean,
			handler: DeepSeekConnectionHandler,
			options: DeepSeekConnectionHandlerOptions,
		): (() => Promise<void>) => {
			if (channel !== "/api") throw new Error("dsh-client-connection: only /api supports interception");
			if (typeof matches !== "function" || typeof handler !== "function") throw new Error("dsh-client-connection: invalid interceptor");
			if (this.sharedInterceptor) throw new Error("dsh-client-connection: /api interceptor is already registered");
			const route: DeepSeekConnectionRoute = { channel, match: matches, handler, options };
			const effect = this.ctx.effect(() => {
				this.sharedInterceptor = route;
				return () => { if (this.sharedInterceptor === route) this.sharedInterceptor = undefined; };
			}, "dsh-client-connection: /api interceptor") as unknown;
			return wrapEffectDisposer(effect);
		},
	};

	constructor(ctx: Context) {
		super(ctx, "connection");
	}

	async dispatch(
		method: string,
		payload: unknown,
		signal: AbortSignal,
		request: DeepSeekConnectionDispatchContext,
	): Promise<{ handled: boolean; value?: unknown }> {
		const shared = this.sharedInterceptor;
		if (shared?.match(method)) {
			if (!authorityAllowed(shared, request)) throw Object.assign(new Error("dsh-client-connection: loopback authority required"), { code: "forbidden" });
			return { handled: true, value: await shared.handler(method, payload, signal) };
		}
		for (const route of this.routes.values()) {
			const prefix = `${route.channel.slice(1)}/`;
			if (!method.startsWith(prefix)) continue;
			const endpoint = method.slice(prefix.length);
			if (!endpoint || !route.match(endpoint)) continue;
			if (!authorityAllowed(route, request)) throw Object.assign(new Error("dsh-client-connection: loopback authority required"), { code: "forbidden" });
			return { handled: true, value: await route.handler(endpoint, payload, signal) };
		}
		return { handled: false };
	}
}
