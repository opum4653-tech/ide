/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

type ServiceContext = {
	get?: (name: string) => unknown;
};

export type RemoteDescriptor = {
	id?: string;
	service?: string;
	namespace: string;
	method: string;
	implementation?: string;
	 
	parameters?: ReadonlyArray<{
		name?: string;
		wire?: string;
		source?: "json" | "lookup";
		lookup?: string;
		optional?: boolean;
		acceptsUndefined?: boolean;
		codec?: unknown;
	}>;
	 
	invocation?: { kind: "direct" } | { kind: "context"; context: string; wire?: string; codec?: unknown };
	 
	result?: unknown;
	 
	cancellation?: boolean | { parameter: "signal" };
};

export type RemoteContribution = {
	package: string;
	descriptors: RemoteDescriptor[];
};

export type RemoteErrorCode =
	| "package-invalid"
	| "remote-invalid"
	| "service-unavailable"
	| "method-unavailable"
	| "endpoint-not-registered";

export class RemoteDispatchError extends Error {
	readonly code: RemoteErrorCode;
	readonly endpoint?: string;
	readonly field?: string;
	constructor(code: RemoteErrorCode, message: string, options: { endpoint?: string; field?: string } = {}) {
		super(message);
		this.name = "RemoteDispatchError";
		this.code = code;
		this.endpoint = options.endpoint;
		this.field = options.field;
	}
}

type RemoteBinding = {
	package: string;
	namespace: string;
	method: string;
	service: string;
	implementation: string;
	parameters: ReadonlyArray<{ wire: string }>;
};

const packagePattern = /^[A-Za-z0-9@_./-]{1,160}$/;
const namespacePattern = /^[A-Za-z0-9_.-]{1,80}$/;
const methodPattern = /^[A-Za-z0-9_$.-]{1,80}$/;
const forbiddenMethods = new Set([
	"__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__",
	"__proto__", "constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable",
	"prototype", "toLocaleString", "toString", "valueOf",
]);

function endpointOf(namespace: string, method: string): string {
	return `${namespace}/${method}`;
}

function invalid(code: RemoteErrorCode, message: string, endpoint?: string, field?: string): RemoteDispatchError {
	return new RemoteDispatchError(code, message, { ...(endpoint === undefined ? {} : { endpoint }), ...(field === undefined ? {} : { field }) });
}

function validateDescriptor(descriptor: unknown, index: number): { namespace: string; method: string; service: string; implementation: string; parameters: ReadonlyArray<{ wire: string }> } {
	if (!descriptor || typeof descriptor !== "object" || Array.isArray(descriptor)) {
		throw invalid("remote-invalid", `DeepSeek remote descriptor[${index}] must be an object`);
	}
	const value = descriptor as Record<string, unknown>;
	const namespace = value.namespace;
	const method = value.method;
	if (typeof namespace !== "string" || !namespacePattern.test(namespace)) {
		throw invalid("remote-invalid", `DeepSeek remote descriptor[${index}].namespace is invalid`);
	}
	if (typeof method !== "string" || !methodPattern.test(method) || forbiddenMethods.has(method)) {
		throw invalid("remote-invalid", `DeepSeek remote descriptor[${index}].method is invalid`);
	}
	const service = typeof value.service === "string" ? value.service : namespace;
	const implementation = typeof value.implementation === "string" ? value.implementation : method;
	const params = Array.isArray(value.parameters)
		? value.parameters
			.filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
			.map((p) => ({ wire: typeof p.wire === "string" ? p.wire : (typeof p.name === "string" ? p.name : "") }))
			.filter((p) => p.wire.length > 0)
		: [];
	return { namespace, method, service, implementation, parameters: params };
}

export class RemoteDispatcher {
	private readonly registrations = new Map<string, Map<string, RemoteBinding>>();

	// eslint-disable-next-line @typescript-eslint/no-unused-vars
	constructor(_discoverServices?: (context: ServiceContext) => readonly RemoteContribution[]) {

	}

	register(contribution: unknown, _context: ServiceContext | null): { package: string; count: number } {
		if (!contribution || typeof contribution !== "object" || Array.isArray(contribution)) {
			throw invalid("remote-invalid", "DeepSeek remote contribution must be an object");
		}
		const value = contribution as Record<string, unknown>;
		const packageName = value.package;
		if (typeof packageName !== "string" || !packagePattern.test(packageName)) {
			throw invalid("package-invalid", "DeepSeek remote package is invalid");
		}
		const descriptors = value.descriptors;
		if (!Array.isArray(descriptors) || descriptors.length === 0 || descriptors.length > 256) {
			throw invalid("remote-invalid", "DeepSeek remote descriptors must contain 1-256 entries");
		}
		const validated = descriptors.map((descriptor, index) => validateDescriptor(descriptor, index));
		const newEndpoints = new Map<string, RemoteBinding>();
		for (const descriptor of validated) {
			const endpoint = endpointOf(descriptor.namespace, descriptor.method);
			if (newEndpoints.has(endpoint)) {
				throw invalid("remote-invalid", `DeepSeek remote endpoint is duplicated: ${endpoint}`, endpoint);
			}

			for (const [existingPackage, existingEndpoints] of this.registrations) {
				if (existingPackage === packageName) continue;
				if (existingEndpoints.has(endpoint)) {
					throw invalid("remote-invalid", `DeepSeek remote endpoint is already registered: ${endpoint}`, endpoint);
				}
			}
			newEndpoints.set(endpoint, { package: packageName, ...descriptor });
		}
		this.registrations.set(packageName, newEndpoints);
		return { package: packageName, count: descriptors.length };
	}

	unregister(packageName: unknown): { package: string; removed: boolean } {
		if (typeof packageName !== "string") return { package: "", removed: false };
		return { package: packageName, removed: this.registrations.delete(packageName) };
	}

	clear(): void {
		this.registrations.clear();
	}

	list(): Array<{ package: string; endpoint: string }> {
		const out: Array<{ package: string; endpoint: string }> = [];
		for (const endpoints of this.registrations.values()) {
			for (const endpoint of endpoints.keys()) {
				out.push({ package: endpoints.get(endpoint)!.package, endpoint });
			}
		}
		return out;
	}

	describe(endpoint: string): (RemoteDescriptor & { package: string }) | undefined {
		for (const endpoints of this.registrations.values()) {
			const binding = endpoints.get(endpoint);
			if (binding) {
				return {
					package: binding.package,
					namespace: binding.namespace,
					method: binding.method,
					service: binding.service,
					implementation: binding.implementation,
					parameters: binding.parameters,
				};
			}
		}
		return undefined;
	}

	describeAll(): Array<RemoteDescriptor & { package: string }> {
		const out: Array<RemoteDescriptor & { package: string }> = [];
		for (const endpoints of this.registrations.values()) {
			for (const binding of endpoints.values()) {
				out.push({
					package: binding.package,
					namespace: binding.namespace,
					method: binding.method,
					service: binding.service,
					implementation: binding.implementation,
					parameters: binding.parameters,
				});
			}
		}
		return out;
	}

	async invoke(input: unknown, context: ServiceContext | null): Promise<unknown> {
		if (!input || typeof input !== "object" || Array.isArray(input)) {
			throw invalid("remote-invalid", "DeepSeek remote payload must be an object");
		}
		const value = input as Record<string, unknown>;
		const namespace = value.namespace;
		const method = value.method;
		if (typeof namespace !== "string" || typeof method !== "string") {
			throw invalid("remote-invalid", "DeepSeek remote namespace and method are required");
		}
		if (!namespacePattern.test(namespace) || !methodPattern.test(method) || forbiddenMethods.has(method)) {
			throw invalid("remote-invalid", "DeepSeek remote namespace or method is invalid", endpointOf(String(namespace), String(method)));
		}
		const endpoint = endpointOf(namespace, method);
		let binding: RemoteBinding | undefined;
		for (const endpoints of this.registrations.values()) {
			const candidate = endpoints.get(endpoint);
			if (candidate) {
				binding = candidate;
				break;
			}
		}
		if (!binding) {
			throw invalid("endpoint-not-registered", `DeepSeek remote endpoint is not registered: ${endpoint}`, endpoint);
		}
		const service = context?.get?.(binding.service);
		if (!service || (typeof service !== "object" && typeof service !== "function")) {
			throw invalid("service-unavailable", `DeepSeek remote service is unavailable: ${binding.service}`, endpoint);
		}
		const callable = (service as Record<string, unknown>)[binding.implementation];
		if (typeof callable !== "function") {
			throw invalid("method-unavailable", `DeepSeek remote method is unavailable: ${binding.service}/${binding.implementation}`, endpoint);
		}
		const rawArgs = value.args;
		let args: unknown[];
		if (rawArgs === undefined) {
			args = [];
		} else if (Array.isArray(rawArgs)) {
			if (rawArgs.length > 32) {
				throw invalid("remote-invalid", "DeepSeek remote args must be an array of at most 32 values", endpoint);
			}
			args = rawArgs.slice();
		} else if (typeof rawArgs === "object" && rawArgs !== null) {
			const named = rawArgs as Record<string, unknown>;
			if (Object.keys(named).length > 32) {
				throw invalid("remote-invalid", "DeepSeek remote args must contain at most 32 values", endpoint);
			}
			args = binding.parameters.map((parameter) => named[parameter.wire]);
		} else {
			throw invalid("remote-invalid", "DeepSeek remote args must be an array or object", endpoint);
		}
		return await (callable as (...args: unknown[]) => unknown).apply(service, args);
	}
}
