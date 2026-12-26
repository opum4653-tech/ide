/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";
import type { PluginBundle, PluginEntryOptions } from "@app/pluginHost";
import type { SandboxPolicyService, SandboxRuntime, SubprocessRuntime } from "../../../deepseek/subprocessRuntime";

export const DEEPSEEK_EXECUTION_PACKAGES = new Set([
	"@deepseek-ai/dsh-subprocess-local",
	"@deepseek-ai/dsh-sandbox-local",
	"@deepseek-ai/dsh-sandbox-policy",
]);

export interface DeepSeekExecutionServices {
	subprocess: SubprocessRuntime;
	sandboxPolicy: SandboxPolicyService;
	sandbox: SandboxRuntime;
}

export function createDshExecutionAdapter(packageName: string, services: DeepSeekExecutionServices) {
	if (!DEEPSEEK_EXECUTION_PACKAGES.has(packageName)) return undefined;
	const moduleName = packageName.replace(/^@deepseek-ai\//u, "");
	return {
		name: packageName,
		package: moduleName,
		async apply(context: { provide?: (name: string, value: unknown) => unknown }): Promise<() => Promise<void>> {
			const disposers: Array<() => unknown> = [];
			for (const [key, value] of [
				["subprocess", services.subprocess],
				["sandboxPolicy", services.sandboxPolicy],
				["sandbox", services.sandbox],
			] as const) {
				const restore = context.provide?.(key, value);
				if (typeof restore === "function") disposers.push(restore as () => unknown);
			}
			return async () => {
				for (const dispose of disposers.reverse()) await dispose();
			};
		},
	};
}

const DEEPSEEK_CORE_PACKAGE_NAMES = new Set([
	"@deepseek-ai/dsh-typert-registry",
	"@deepseek-ai/dsh-system-prompt",
	"@deepseek-ai/dsh-llm",
	"@deepseek-ai/dsh-session",
	"@deepseek-ai/dsh-agent",
	"@deepseek-ai/dsh-tools",
	"@deepseek-ai/dsh-subagent",
	"@deepseek-ai/dsh-web",
]);

const deepSeekCordisInvocationMethods: Readonly<Record<string, readonly string[]>> = {
	pi: ["get", "listSessions", "listPersistedSessions", "listProviders", "listModels", "complete", "listTools", "executeTool", "prompt", "abort", "invokeCapability"],
	typert: ["get", "list", "getPackage", "listPackages", "toJSONSchema", "revision"],
	systemPrompt: ["list", "sections", "render"],
	llm: ["listProviders", "listModels", "resolveModelInfo", "discoverModels", "complete"],
	sessions: ["get", "list", "create", "load", "listPersisted", "history", "info", "usage", "selectModel"],
	session: ["get", "list", "create", "load", "listPersisted", "history", "info", "usage", "selectModel"],
	agents: ["get", "list", "currentInitiator"],
	tools: ["schemas", "execute"],
	subagents: ["list", "getProvider", "run"],
	web: ["search", "fetch", "status"],
};

export function isDeepSeekCorePackage(name: string): boolean {
	return DEEPSEEK_CORE_PACKAGE_NAMES.has(name);
}

export function allowDeepSeekCordisInvocation(service: string, method: string): boolean {
	return deepSeekCordisInvocationMethods[service]?.includes(method) ?? false;
}

export function normalizeDeepSeekRuntimeEntry<T extends { id: string; name: string; config?: unknown }>(
	entry: T,
	ninsorAgentHomeDir: string,
): T {
	if (entry.name === "@deepseek-ai/cordis-plugin-hmr" && (!entry.config || typeof entry.config !== "object" || !("root" in entry.config))) {
		return { ...entry, config: { root: ["."] } };
	}
	if (entry.name === "@deepseek-ai/dsh-session-persistence-jsonl" && (!entry.config || typeof entry.config !== "object" || !("root" in entry.config))) {
		return { ...entry, config: { root: join(ninsorAgentHomeDir, "sessions") } };
	}
	if ((entry.id === "tool-fs-search" || entry.id === "app-dsh-tool-fs-search")
		&& (!entry.config || typeof entry.config !== "object" || !("sampleOverCapGlobResults" in entry.config))) {
		return { ...entry, config: { sampleOverCapGlobResults: false } };
	}
	if ((entry.id === "agent-default-model" || entry.id === "app-dsh-agent-default-model")
		&& (!entry.config || typeof entry.config !== "object"
			|| typeof (entry.config as { provider?: unknown }).provider !== "string"
			|| !(entry.config as { model?: unknown }).model
			|| typeof (entry.config as { model?: unknown }).model !== "string")) {
		return { ...entry, config: { provider: "pi", model: "default" } };
	}
	if ((entry.id === "tool-subagent" || entry.id === "app-dsh-tool-subagent")
		&& (!entry.config || typeof entry.config !== "object" || typeof (entry.config as { provider?: unknown }).provider !== "string")) {
		return { ...entry, config: { provider: "spawn", toolName: "subagent", backgroundMode: "continuable" } };
	}
	return entry;
}

export function deepSeekCoreRuntimeEntries(
	profileEntries: readonly { id: string; name: string; config?: unknown; disabled?: boolean }[] = [],
	ninsorAgentHomeDir: string,
): Array<{ id: string; name: string; config?: unknown; disabled?: boolean }> {
	const coreIds = new Set(["typert", "systemPrompt", "llm", "session", "agent", "tools", "subagent", "web"]);
	const extra = profileEntries
		.filter((entry) => !coreIds.has(entry.id) && !isDeepSeekCorePackage(entry.name))
		.filter((entry) => entry.name.startsWith("@deepseek-ai/") || entry.name.startsWith("@cordisjs/"))
		.map((entry) => normalizeDeepSeekRuntimeEntry({ ...entry }, ninsorAgentHomeDir));
	const merged = new Map<string, { id: string; name: string; config?: unknown; disabled?: boolean }>();
	for (const entry of extra) merged.set(entry.id, entry);
	return [...merged.values()];
}

export function filterPublishedCoreBundle(bundle: PluginBundle, ninsorAgentHomeDir: string): PluginBundle {
	const coreIds = new Set(["typert", "systemPrompt", "llm", "session", "agent", "tools", "subagent", "web"]);
	const normalizeEntry = (entry: PluginEntryOptions): PluginEntryOptions => {
		if (entry.id === "hmr" && (!entry.config || typeof entry.config !== "object" || !("root" in entry.config))) {
			return { ...entry, config: { root: ["."] } };
		}
		if (entry.id === "session-persistence-jsonl" && (!entry.config || typeof entry.config !== "object" || !("root" in entry.config))) {
			return { ...entry, config: { root: join(ninsorAgentHomeDir, "sessions") } };
		}
		if ((entry.id === "tool-fs-search" || entry.id === "app-dsh-tool-fs-search")
			&& (!entry.config || typeof entry.config !== "object" || !("sampleOverCapGlobResults" in entry.config))) {
			return { ...entry, config: { sampleOverCapGlobResults: false } };
		}
		return entry;
	};
	const entries = bundle.entries.filter((entry) => !coreIds.has(entry.id) && !isDeepSeekCorePackage(entry.name)).map(normalizeEntry);
	const patches = (bundle.patches ?? []).map((layer) => layer.flatMap((patch) => {
		if (patch.insert !== undefined) {
			const inserts = Array.isArray(patch.insert) ? patch.insert : [patch.insert];
			const filtered = inserts.filter((entry) => !coreIds.has(entry.id) && !isDeepSeekCorePackage(entry.name));
			if (!filtered.length) return [];
			return [{ ...patch, insert: Array.isArray(patch.insert) ? filtered.map(normalizeEntry) : normalizeEntry(filtered[0]!) }];
		}
		if ((patch.id !== undefined && coreIds.has(patch.id)) || (patch.name !== undefined && isDeepSeekCorePackage(patch.name))) {
			return [];
		}
		if (patch.id === "hmr" && patch.config === undefined) return [{ ...patch, config: { root: ["."] } }];
		if (patch.id === "session-persistence-jsonl" && patch.config === undefined) return [{ ...patch, config: { root: join(ninsorAgentHomeDir, "sessions") } }];
		if (patch.id === "tool-fs-search" && patch.config === undefined) return [{ ...patch, config: { sampleOverCapGlobResults: false } }];
		if (patch.id === "tool-subagent" && patch.config === undefined) {
			return [{ ...patch, config: { provider: "spawn", toolName: "subagent", backgroundMode: "continuable" } }];
		}
		return [patch];
	}));
	return { entries, patches };
}
