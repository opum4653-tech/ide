/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { defaultAgentWorkspaceDir } from "../../../../../platform/agent/node/host/core/hostPaths";
import { DEEPSEEK_PI_CAPABILITIES } from "../../../../../platform/agent/node/host/core/dshBridgeHelpers";

export type DeepSeekNinsorCapabilityName = "session" | "web" | "subagent";

export type DeepSeekNinsorCapabilityMethodMap = {
	session: "get" | "list" | "listWorkspaces";
	web: "status" | "search" | "fetch";
	subagent: "list" | "prompt" | "interrupt";
};

export type DeepSeekNinsorCapabilityInvocationContext = {
	signal: AbortSignal;
	requestId?: string;
	caller?: string;
};

export type DeepSeekNinsorCapabilityRuntime = {
	capabilities: Readonly<Record<DeepSeekNinsorCapabilityName, readonly string[]>>;
	invoke: (
		capability: DeepSeekNinsorCapabilityName,
		method: string,
		args?: unknown,
		context?: Partial<DeepSeekNinsorCapabilityInvocationContext>,
	) => Promise<unknown>;
};

export type DeepSeekNinsorCapabilityHandlers = {
	session: {
		get: (context: DeepSeekNinsorCapabilityInvocationContext) => unknown;
		list: (cwd: string, context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
		listWorkspaces: (context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
	};
	web?: {
		status: (context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
		search: (query: string, maxResults: number | undefined, context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
		fetch: (url: string, context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
	};
	subagent: {
		list: (parentSessionId: string, context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
		prompt: (parentSessionId: string, childSessionId: string, text: string, context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
		interrupt: (parentSessionId: string, childSessionId: string, context: DeepSeekNinsorCapabilityInvocationContext) => Promise<unknown>;
	};
};

export type DeepSeekNinsorCapabilityAudit = {
	capability: DeepSeekNinsorCapabilityName;
	method: string;
	outcome: "success" | "failure";
	durationMs: number;
	requestId?: string;
	caller?: string;
};

type JsonRecord = Record<string, unknown>;

function capabilityIsJsonValue(value: unknown, ancestors = new Set<object>()): boolean {
	if (value === null || typeof value === "string" || typeof value === "boolean") return true;
	if (typeof value === "number") return Number.isFinite(value);
	if (!value || typeof value !== "object") return false;
	if (ancestors.has(value)) return false;
	ancestors.add(value);
	try {
		if (Array.isArray(value)) return value.every((item) => capabilityIsJsonValue(item, ancestors));
		if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return false;
		return Object.values(value as JsonRecord).every((item) => capabilityIsJsonValue(item, ancestors));
	} finally {
		ancestors.delete(value);
	}
}

function capabilityAssertJsonResult(value: unknown, capability: string, method: string): unknown {
	if (!capabilityIsJsonValue(value)) throw new Error(`pi bridge: ${capability}.${method} returned a non-JSON-safe value`);
	return value;
}

function capabilityArgumentsRecord(value: unknown, capability: string, method: string): JsonRecord {
	if (!value || typeof value !== "object" || Array.isArray(value) || !capabilityIsJsonValue(value)) {
		throw new Error(`pi bridge: ${capability}.${method} arguments must be JSON-safe object`);
	}
	return value as JsonRecord;
}

function capabilityOptionalString(args: JsonRecord, key: string): string | undefined {
	if (args[key] === undefined) return undefined;
	if (typeof args[key] !== "string" || !args[key].trim()) throw new Error(`pi bridge: ${key} must be a non-empty string`);
	return args[key];
}

function capabilityRequiredString(args: JsonRecord, key: string): string {
	const value = capabilityOptionalString(args, key);
	if (!value) throw new Error(`pi bridge: ${key} is required`);
	return value;
}

function capabilityOptionalNumber(args: JsonRecord, key: string): number | undefined {
	if (args[key] === undefined) return undefined;
	if (typeof args[key] !== "number" || !Number.isFinite(args[key])) throw new Error(`pi bridge: ${key} must be a finite number`);
	return args[key];
}

function capabilityEnsureKeys(args: JsonRecord, allowed: readonly string[], capability: string, method: string): void {
	const allowedSet = new Set(allowed);
	const unknown = Object.keys(args).find((key) => !allowedSet.has(key));
	if (unknown) throw new Error(`pi bridge: ${capability}.${method} does not accept ${unknown}`);
}

function capabilityIsCapabilityName(value: unknown): value is DeepSeekNinsorCapabilityName {
	return value === "session" || value === "web" || value === "subagent";
}

function capabilityAbortError(): Error {
	return Object.assign(new Error("Pi capability invocation was cancelled"), { name: "AbortError", code: "cancelled" });
}

function capabilityCreateContext(input?: Partial<DeepSeekNinsorCapabilityInvocationContext>): DeepSeekNinsorCapabilityInvocationContext {
	const controller = new AbortController();
	if (input?.signal?.aborted) controller.abort(input.signal.reason);
	else input?.signal?.addEventListener("abort", () => controller.abort(input.signal?.reason), { once: true });
	return { signal: controller.signal, ...(input?.requestId ? { requestId: input.requestId } : {}), ...(input?.caller ? { caller: input.caller } : {}) };
}

async function capabilityWithTimeout<T>(task: (signal: AbortSignal) => Promise<T>, parent: AbortSignal, timeoutMs: number): Promise<T> {
	if (parent.aborted) throw capabilityAbortError();
	if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new Error("pi bridge: timeout must be a positive safe integer");
	const timeout = new AbortController();
	const onAbort = () => timeout.abort(parent.reason);
	parent.addEventListener("abort", onAbort, { once: true });
	const timer = setTimeout(() => timeout.abort(new Error("Pi capability invocation timed out")), timeoutMs);
	try {
		return await Promise.race([
			task(timeout.signal),
			new Promise<T>((_, reject) =>
				timeout.signal.addEventListener("abort", () => reject(timeout.signal.reason instanceof Error ? timeout.signal.reason : capabilityAbortError()), { once: true }),
			),
		]);
	} finally {
		clearTimeout(timer);
		parent.removeEventListener("abort", onAbort);
	}
}

export function createDeepSeekNinsorCapabilityRuntime(
	handlers: DeepSeekNinsorCapabilityHandlers,
	options: { onAudit?: (entry: DeepSeekNinsorCapabilityAudit) => void; timeoutMs?: number } = {},
): DeepSeekNinsorCapabilityRuntime {
	return {
		capabilities: DEEPSEEK_PI_CAPABILITIES,
		invoke: async (capability: DeepSeekNinsorCapabilityName, method: string, rawArgs?: unknown, inputContext?: Partial<DeepSeekNinsorCapabilityInvocationContext>): Promise<unknown> => {
			const context = capabilityCreateContext(inputContext);
			const startedAt = Date.now();
			const audit = (outcome: "success" | "failure") =>
				options.onAudit?.({
					capability,
					method,
					outcome,
					durationMs: Math.max(0, Date.now() - startedAt),
					...(context.requestId ? { requestId: context.requestId } : {}),
					...(context.caller ? { caller: context.caller } : {}),
				});
			try {
				if (!capabilityIsCapabilityName(capability)) throw new Error(`pi bridge: capability is unavailable: ${String(capability)}`);
				const args = capabilityArgumentsRecord(rawArgs ?? {}, capability, method);
				if (!(DEEPSEEK_PI_CAPABILITIES[capability] as readonly string[]).includes(method)) throw new Error(`pi bridge: capability method is unavailable: ${capability}/${method}`);
				if (capability === "session") {
					if (method === "get") {
						capabilityEnsureKeys(args, [], capability, method);
						const result = capabilityAssertJsonResult(handlers.session.get(context), capability, method);
						audit("success");
						return result;
					}
					if (method === "list") {
						capabilityEnsureKeys(args, ["cwd"], capability, method);
						const result = capabilityAssertJsonResult(
							await capabilityWithTimeout((signal) => handlers.session.list(capabilityOptionalString(args, "cwd") ?? defaultAgentWorkspaceDir(), { ...context, signal }), context.signal, options.timeoutMs ?? 30_000),
							capability,
							method,
						);
						audit("success");
						return result;
					}
					capabilityEnsureKeys(args, [], capability, method);
					const result = capabilityAssertJsonResult(await capabilityWithTimeout((signal) => handlers.session.listWorkspaces({ ...context, signal }), context.signal, options.timeoutMs ?? 30_000), capability, method);
					audit("success");
					return result;
				}
				if (capability === "web") {
					if (!handlers.web) throw new Error("pi bridge: web capability is unavailable (use pi-web-access)");
					if (method === "status") {
						capabilityEnsureKeys(args, [], capability, method);
						const result = capabilityAssertJsonResult(await capabilityWithTimeout((signal) => handlers.web!.status({ ...context, signal }), context.signal, options.timeoutMs ?? 30_000), capability, method);
						audit("success");
						return result;
					}
					if (method === "search") {
						capabilityEnsureKeys(args, ["query", "maxResults"], capability, method);
						const result = capabilityAssertJsonResult(await capabilityWithTimeout((signal) => handlers.web!.search(capabilityRequiredString(args, "query"), capabilityOptionalNumber(args, "maxResults"), { ...context, signal }), context.signal, options.timeoutMs ?? 30_000), capability, method);
						audit("success");
						return result;
					}
					capabilityEnsureKeys(args, ["url"], capability, method);
					const result = capabilityAssertJsonResult(await capabilityWithTimeout((signal) => handlers.web!.fetch(capabilityRequiredString(args, "url"), { ...context, signal }), context.signal, options.timeoutMs ?? 30_000), capability, method);
					audit("success");
					return result;
				}
				if (method === "list") {
					capabilityEnsureKeys(args, ["parentSessionId"], capability, method);
					const result = capabilityAssertJsonResult(await capabilityWithTimeout((signal) => handlers.subagent.list(capabilityRequiredString(args, "parentSessionId"), { ...context, signal }), context.signal, options.timeoutMs ?? 30_000), capability, method);
					audit("success");
					return result;
				}
				capabilityEnsureKeys(args, ["parentSessionId", "childSessionId", "text"], capability, method);
				const parentSessionId = capabilityRequiredString(args, "parentSessionId");
				const childSessionId = capabilityRequiredString(args, "childSessionId");
				const result = capabilityAssertJsonResult(
					await capabilityWithTimeout(
						(signal) =>
							method === "interrupt"
								? handlers.subagent.interrupt(parentSessionId, childSessionId, { ...context, signal })
								: handlers.subagent.prompt(parentSessionId, childSessionId, capabilityRequiredString(args, "text"), { ...context, signal }),
						context.signal,
						options.timeoutMs ?? 30_000,
					),
					capability,
					method,
				);
				audit("success");
				return result;
			} catch (error) {
				audit("failure");
				throw error;
			}
		},
	};
}
