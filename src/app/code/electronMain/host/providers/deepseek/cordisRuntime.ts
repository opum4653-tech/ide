/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@app/storage";
import * as AppCordis from "@app/cordis";
import { DeepSeekCordisRuntime, type DeepSeekCordisPluginEntry, type DeepSeekCordisRuntimeSnapshot, type PluginBundle } from "@app/pluginHost";
import { resolveDeepSeekRuntimeModule } from "../../../deepseek/deepseekRuntime";
import { SandboxPolicyService, SandboxRuntime, SubprocessRuntime } from "../../../deepseek/subprocessRuntime";
import { createProfileArtifactResolvers } from "../../workspace/profileArtifactResolution";
import { createDefaultAgentHostState } from "../../../../../platform/agent/node/host/core/defaultState";
import { defaultAgentWorkspaceDir } from "../../../../../platform/agent/node/host/core/hostPaths";
import { artifactPackageJsonByName } from "../../plugins/profile/paths";
import type { AgentHostState } from "../../../../../platform/agent/node/host/core/stateShape";
import { listWorkspaces } from "../../permissions/workbenchScope";
import {
	createDeepSeekNinsorBridge,
	createDeepSeekNinsorLlmInterceptor,
	createDeepSeekNinsorToolInterceptor,
	type DeepSeekNinsorBridgeRuntime,
} from "./cordisBridge";
import { createDeepSeekNinsorCapabilityRuntime } from "./cordisCapability";
import {
	allowDeepSeekCordisInvocation,
	createDshExecutionAdapter,
	DEEPSEEK_EXECUTION_PACKAGES,
	deepSeekCoreRuntimeEntries as deepSeekCoreRuntimeEntriesWithHome,
	filterPublishedCoreBundle as filterPublishedCoreBundleWithHome,
	isDeepSeekCorePackage,
	normalizeDeepSeekRuntimeEntry as normalizeDeepSeekRuntimeEntryWithHome,
} from "./cordisEntries";

export type {
	DeepSeekGenerateOptions,
	DeepSeekNinsorBridge,
	DeepSeekNinsorBridgeRuntime,
	DeepSeekNinsorStream,
} from "./cordisBridge";
export type {
	DeepSeekNinsorCapabilityAudit,
	DeepSeekNinsorCapabilityHandlers,
	DeepSeekNinsorCapabilityInvocationContext,
	DeepSeekNinsorCapabilityMethodMap,
	DeepSeekNinsorCapabilityName,
	DeepSeekNinsorCapabilityRuntime,
} from "./cordisCapability";
export {
	createDeepSeekNinsorBridge,
	createDeepSeekNinsorLlmInterceptor,
	createDeepSeekNinsorToolInterceptor,
} from "./cordisBridge";
export { createDeepSeekNinsorCapabilityRuntime } from "./cordisCapability";
export { allowDeepSeekCordisInvocation, isDeepSeekCorePackage } from "./cordisEntries";

let state: AgentHostState = createDefaultAgentHostState();
let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;
let promptFn: any = async () => undefined;
let abortFn: any = () => undefined;
let listSessions: (cwd: string) => Promise<readonly unknown[]> = async () => [];
let listSubagentChildren: (parentSessionId: string) => Promise<readonly unknown[]> = async () => [];
let promptSubagent: (
	parentSessionId: string,
	childSessionId: string,
	parts: readonly unknown[],
) => Promise<unknown> = async () => undefined;
let interruptSubagent: (parentSessionId: string, childSessionId: string) => Promise<unknown> = async () => undefined;
let ninsorAgentHome: () => string = () => agentHome();
let profileArtifactModuleUrl: (id: string) => string = (id) => id;

export function installDeepSeekCordisRuntime(deps: {
	state: AgentHostState;
	emitPluginEvent: (type: string, payload: unknown) => void;
	prompt: (text: string) => Promise<unknown>;
	abort: () => Promise<unknown> | unknown;
	listSessions: (cwd: string) => Promise<readonly unknown[]>;
	listSubagentChildren: (parentSessionId: string) => Promise<readonly unknown[]>;
	promptSubagent: (
		parentSessionId: string,
		childSessionId: string,
		parts: readonly unknown[],
	) => Promise<unknown>;
	interruptSubagent: (parentSessionId: string, childSessionId: string) => Promise<unknown>;
	ninsorAgentHome: () => string;
	profileArtifactModuleUrl: (id: string) => string;
}): void {
	if (deps.state) state = deps.state;
	if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
	if (deps.prompt) promptFn = deps.prompt;
	if (deps.abort) abortFn = deps.abort;
	if (deps.listSessions) listSessions = deps.listSessions;
	if (deps.listSubagentChildren) listSubagentChildren = deps.listSubagentChildren;
	if (deps.promptSubagent) promptSubagent = deps.promptSubagent;
	if (deps.interruptSubagent) interruptSubagent = deps.interruptSubagent;
	if (deps.ninsorAgentHome) ninsorAgentHome = deps.ninsorAgentHome;
	if (deps.profileArtifactModuleUrl) profileArtifactModuleUrl = deps.profileArtifactModuleUrl;
}

export function normalizeDeepSeekRuntimeEntry<T extends { id: string; name: string; config?: unknown }>(entry: T): T {
	return normalizeDeepSeekRuntimeEntryWithHome(entry, ninsorAgentHome());
}

export function deepSeekCoreRuntimeEntries(profileEntries: readonly { id: string; name: string; config?: unknown; disabled?: boolean }[] = []) {
	return deepSeekCoreRuntimeEntriesWithHome(profileEntries, ninsorAgentHome());
}

export function filterPublishedCoreBundle(bundle: PluginBundle): PluginBundle {
	return filterPublishedCoreBundleWithHome(bundle, ninsorAgentHome());
}

export function currentSessionProjection(): Record<string, unknown> | undefined {
	const session = state.session;
	if (!session) return undefined;
	return {
		sessionId: session.sessionId,
		...(state.cwd ? { cwd: state.cwd } : {}),
		...(state.model?.id ? { modelId: state.model.id } : {}),
	};
}

export function createDeepSeekNinsorToolPlugin(runtime: DeepSeekNinsorBridgeRuntime): (context: unknown) => void | (() => void | Promise<void>) {
	return (context) => {
		const target = context as { get?: (name: string, strict?: boolean) => unknown };
		const tools = target.get?.("tools") as {
			register?: (definition: unknown) => () => void;
			get?: (name: string) => unknown;
		} | undefined;
		if (!tools?.register) return undefined;
		const register = tools.register;
		let disposers: Array<() => void> = [];
		const sync = (): void => {
			for (const dispose of disposers.reverse()) dispose();
			disposers = [];
			for (const tool of state.toolRegistry.list()) {
				if (typeof tools.get === "function" && tools.get(tool.name) !== undefined) continue;
				try {
					const dispose = register({
						name: tool.name,
						description: tool.description,
						parameters: tool.parameters,
						output: {
							schema: {},
							render: (_args: unknown, value: unknown) => [{ type: "text", text: JSON.stringify(value) ?? String(value) }],
						},
						execute: async (args: unknown, exec: { signal: AbortSignal }) => {
							const result = await runtime.executeTool(tool.name, args, exec.signal);
							return result && typeof result === "object" && "details" in result
								? (result as { details: unknown }).details
								: result;
						},
					});
					if (typeof dispose === "function") disposers.push(dispose);
				} catch (error) {
					console.warn(`[app] failed to register Pi tool in DeepSeek registry: ${tool.name}`, error);
				}
			}
		};
		sync();
		state.deepSeekNinsorToolSync = sync;
		return () => {
			if (state.deepSeekNinsorToolSync === sync) state.deepSeekNinsorToolSync = null;
			for (const dispose of disposers.reverse()) dispose();
			disposers = [];
		};
	};
}

export async function syncDeepSeekCordisRuntime(entries: readonly { id: string; name: string; config?: unknown; disabled?: boolean }[]): Promise<void> {
	const cwd = state.cwd ?? defaultAgentWorkspaceDir();
	const packageJsonByName = await artifactPackageJsonByName(state.profilePackagePaths, state.cwd);
	if (!packageJsonByName.has("@deepseek-ai/dsh-base") || !packageJsonByName.get("@deepseek-ai/cordis")) {
		if (state.deepSeekCordisRuntime) {
			state.deepSeekCordisSnapshot = await state.deepSeekCordisRuntime.dispose();
			state.deepSeekCordisRuntime = null;
		}
		state.deepSeekCordisSnapshot = null;
		return;
	}
	const resolvers = createProfileArtifactResolvers({
		packageJsonByName,
		profilePackageJson: state.profilePackageJson,
	});
	const importer = async (specifier: string): Promise<unknown> => {
		if (specifier === "@deepseek-ai/cordis" || specifier === "@cordisjs/core") return AppCordis;
		const runtimeAlias = resolveDeepSeekRuntimeModule(specifier);
		if (runtimeAlias !== undefined) return runtimeAlias;
		const packageJson = packageJsonByName.get(specifier) ?? await resolvers.resolvePackageJson(specifier);
		packageJsonByName.set(specifier, packageJson);
		return import(/* @vite-ignore */ profileArtifactModuleUrl(await resolvers.resolveModule(specifier, packageJson)));
	};
	const cordisModule = await importer("@deepseek-ai/cordis");
	const runtimeEntries: DeepSeekCordisPluginEntry[] = [];
	for (const entry of entries) {
		if (resolveDeepSeekRuntimeModule(entry.name) !== undefined) {
			runtimeEntries.push(entry as DeepSeekCordisPluginEntry);
			continue;
		}
		try {
			const packageJson = await resolvers.resolvePackageJson(entry.name);
			await resolvers.resolveModule(entry.name, packageJson);
			runtimeEntries.push(entry as DeepSeekCordisPluginEntry);
		} catch { /* skip missing module */ }
	}
	const executionServices = {
		subprocess: state.subprocessRuntime ?? new SubprocessRuntime(),
		sandboxPolicy: (state.context?.get("sandboxPolicy") as SandboxPolicyService) ?? new SandboxPolicyService({ workspaceRoot: cwd }),
		sandbox: (state.context?.get("sandbox") as SandboxRuntime) ?? new SandboxRuntime(),
	};
	const ninsorAgentBridgeRuntime: DeepSeekNinsorBridgeRuntime = {
		getSession: () => {
			const session = state.session;
			return session ? { sessionId: session.sessionId, cwd: state.cwd ?? undefined, modelId: state.model?.id } : undefined;
		},
		listPersistedSessions: (targetCwd) => listSessions(targetCwd).then((items) => items),
		getProviders: () => state.modelRuntime?.getProviders().map((provider) => ({ id: provider.id, name: provider.name })) ?? [],
		getModels: (provider) => state.modelRuntime?.getModels(provider) ?? [],
		getModel: (provider, model) => state.modelRuntime?.getModel(provider, model),
		getCurrentModel: () => state.model,
		listTools: () => state.toolRegistry.list().map((tool) => ({ name: tool.name, label: tool.label, description: tool.description })),
		executeTool: async (name, argumentsValue, signal) => {
			const tool = state.toolRegistry.list().find((candidate) => candidate.name === name);
			if (!tool) throw new Error(`pi bridge: tool is unavailable: ${name}`);
			const session = state.session;
			if (!session) throw new Error("pi bridge: AgentSession is not ready");
			const toolCallId = `deepseek-cordis:${name}:${Date.now().toString(36)}`;
			const result = await tool.execute(
				toolCallId,
				argumentsValue,
				signal,
				undefined,
				session.extensionRunner.createToolContext(toolCallId, signal),
			);
			return { content: result.content, details: result.details, ...(result.usage ? { usage: result.usage } : {}) };
		},
		prompt: promptFn,
		abort: abortFn,
		capability: createDeepSeekNinsorCapabilityRuntime({
			session: {
				get: () => currentSessionProjection(),
				list: (targetCwd) => listSessions(targetCwd),
				listWorkspaces: () => listWorkspaces(),
			},
			subagent: {
				list: (parentSessionId) => listSubagentChildren(parentSessionId),
				prompt: (parentSessionId, childSessionId, text) => promptSubagent(parentSessionId, childSessionId, [{ type: "text", text }]),
				interrupt: (parentSessionId, childSessionId) => interruptSubagent(parentSessionId, childSessionId),
			},
		}, {
			onAudit: (entry) => emitPluginEvent("deepseek-cordis/pi-capability", entry),
		}),
	};
	const nextRuntime = new DeepSeekCordisRuntime({
		cordisModule,
		importer: async (specifier) => {
			const executionAdapter = DEEPSEEK_EXECUTION_PACKAGES.has(specifier)
				? createDshExecutionAdapter(specifier, executionServices)
				: undefined;
			if (executionAdapter) return { default: executionAdapter };
			return importer(specifier);
		},
		bootstrap: (context) => {
			const target = context as {
				provide?: (name: string, value: unknown) => unknown;
				on?: (name: string, listener: (...args: any[]) => unknown, options?: unknown) => () => unknown;
			};
			if (typeof target.provide !== "function") throw new Error("deepseek-cordis: Context.provide is unavailable for Pi bridge");
			const disposers: Array<() => unknown> = [];
			for (const [key, value] of [
				["subprocess", executionServices.subprocess],
				["sandboxPolicy", executionServices.sandboxPolicy],
				["sandbox", executionServices.sandbox],
			] as const) {
				const restore = target.provide?.(key, value);
				if (typeof restore === "function") disposers.push(restore as () => unknown);
			}
			const provided = target.provide("pi", createDeepSeekNinsorBridge(ninsorAgentBridgeRuntime));
			if (typeof provided === "function") disposers.push(provided as () => unknown);
			const sessionsProvided = target.provide("sessions", { list: () => ninsorAgentBridgeRuntime.listPersistedSessions(cwd) });
			if (typeof sessionsProvided === "function") disposers.push(sessionsProvided as () => unknown);
			if (typeof target.on === "function") {
				const disposeLlm = target.on("llm/stream", createDeepSeekNinsorLlmInterceptor(ninsorAgentBridgeRuntime), { prepend: true });
				if (typeof disposeLlm === "function") disposers.push(disposeLlm);
				const disposeTools = target.on("tools/execute", createDeepSeekNinsorToolInterceptor(ninsorAgentBridgeRuntime), { prepend: true });
				if (typeof disposeTools === "function") disposers.push(disposeTools);
			}
			return async () => {
				for (const dispose of disposers.reverse()) await dispose();
			};
		},
		onPluginActive: (context, entry) => entry.name === "@deepseek-ai/dsh-tools" ? createDeepSeekNinsorToolPlugin(ninsorAgentBridgeRuntime)(context) : undefined,
		allowInvocation: allowDeepSeekCordisInvocation,
		onEvent: (type, payload) => emitPluginEvent(`deepseek-cordis/${type}`, payload),
	});
	let nextSnapshot: DeepSeekCordisRuntimeSnapshot;
	try {
		nextSnapshot = await nextRuntime.load(runtimeEntries);
	} catch (error) {
		await nextRuntime.dispose().catch((disposeError) => {
			console.warn("[app] failed to dispose rejected DeepSeek Cordis runtime", disposeError);
		});
		throw error;
	}
	const previousRuntime = state.deepSeekCordisRuntime;
	state.deepSeekCordisRuntime = nextRuntime;
	state.deepSeekCordisSnapshot = nextSnapshot;
	state.deepSeekNinsorToolSync?.();
	await previousRuntime?.dispose();
	emitPluginEvent("deepseek-cordis/snapshot", state.deepSeekCordisSnapshot);
}
