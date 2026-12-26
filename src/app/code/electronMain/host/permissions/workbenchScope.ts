/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { agentHome } from "@app/storage";

import { casdoorAuth } from "../../casdoor/casdoorAuth";
import { createWorkerCasdoorAuthAdapter, getWorkerMainBridge } from "../../agentSlot/workerBridge";
import { DeepSeekTypertService, WorkspaceInvalidPathError, WorkspaceOrderInvalidError, WorkspaceTitleInvalidError } from "../../deepseek/deepseekRuntime";
import type { DeepSeekWorkspace, DeepSeekWorkspaceId } from "../../deepseek/deepseekRuntime";
import { deepSeekCapabilityDefinitions, deepSeekCapabilityRemote } from "../../deepseek/deepseekCapabilities";

import { getInitialisationPromise } from "../../../../platform/agent/node/host/core/initOrchestration";
import { defaultAgentWorkspaceDir } from "../../../../platform/agent/node/host/core/hostPaths";
import { type AgentHostState, } from "../../../../platform/agent/node/host/core/stateShape";
import { createDefaultAgentHostState } from "../../../../platform/agent/node/host/core/defaultState";

export type WorkspaceProjection = {
	workspaceId: string;
	cwd: string;
	path: string;
	title: string;
	sessionCount: number;
	sessionIds: readonly string[];
	createdAt: string;
	updatedAt: string;
	lastTitle?: string;
	archivedSessionIds: readonly string[];
};

export interface NinsorAgentSessionEntry {
	id: string;
	cwd: string;
	path: string;
	modified: Date;
	name?: string;
	firstMessage?: string;
}

let state: AgentHostState = createDefaultAgentHostState();
let listAllNinsorSessions: () => Promise<NinsorAgentSessionEntry[]> = async () => [];

export function installWorkbenchScope(deps: {
	state: AgentHostState;
	listAllNinsorSessions: () => Promise<NinsorAgentSessionEntry[]>;
}): void {
	if (deps.state) state = deps.state;
	listAllNinsorSessions = deps.listAllNinsorSessions;
}

export type WorkspaceRegistryContext = {
	ready: () => Promise<void>;
	create: (path: string, title?: string) => Promise<DeepSeekWorkspace>;
	get: (id: DeepSeekWorkspaceId) => DeepSeekWorkspace | undefined;
	list: () => DeepSeekWorkspace[];
	resolveByPath: (path: string) => Promise<DeepSeekWorkspace | undefined>;
	delete: (id: DeepSeekWorkspaceId) => Promise<boolean>;
	insertBefore: (id: DeepSeekWorkspaceId, beforeId?: DeepSeekWorkspaceId) => Promise<DeepSeekWorkspaceId[]>;
	archiveSession: (sessionId: string, archived?: boolean) => Promise<readonly string[]>;
	readonly archivedSessionIds: readonly string[];
};

const deepSeekCapabilityEntries = [
	["app-dsh-session-query", "sessionQuery", "@deepseek-ai/dsh-session-query"],
	["app-dsh-commands", "commands", "@deepseek-ai/dsh-commands"],
	["app-dsh-goal", "goals", "@deepseek-ai/dsh-goal"],
	["app-dsh-file-reference", "fileReferences", "@deepseek-ai/dsh-file-reference"],
	["app-dsh-plugin-inventory", "pluginInventory", "@deepseek-ai/dsh-host-plugin-inventory"],
	["app-dsh-message-feedback", "messageFeedback", "@deepseek-ai/dsh-message-feedback"],
	["app-dsh-session-reference", "sessionReferenceResolver", "@deepseek-ai/dsh-session-reference"],
] as const;

function captureDeepSeekCapabilityServices(): Map<string, unknown> {
	const captured = new Map<string, unknown>();
	for (const [, serviceKey] of deepSeekCapabilityEntries) {
		const service = state.context?.get(serviceKey);
		if (service !== undefined) captured.set(serviceKey, service);
	}
	return captured;
}

function capabilityFallbackService(definition: typeof deepSeekCapabilityDefinitions[number], remotes: Record<string, unknown>): Record<string, Function> | undefined {
	const fallback: Record<string, Function> = {};
	for (const method of definition.methods) {
		const suffix = `${method[0]!.toUpperCase()}${method.slice(1)}`;
		const implementation = remotes[`${definition.serviceKey}${suffix}`] ?? remotes[method];
		if (typeof implementation === "function") fallback[method] = implementation as Function;
	}
	for (const descriptor of definition.descriptors) {
		const implementation = fallback[descriptor.method];
		if (implementation && descriptor.implementation !== descriptor.method) fallback[descriptor.implementation] = implementation;
	}
	return Object.keys(fallback).length ? fallback : undefined;
}

function ensureCapabilityServiceAliases(service: unknown, definition: typeof deepSeekCapabilityDefinitions[number]): unknown {
	if (!service || (typeof service !== "object" && typeof service !== "function")) return service;
	const target = service as Record<string, unknown>;
	for (const descriptor of definition.descriptors) {
		if (descriptor.implementation === descriptor.method || typeof target[descriptor.implementation] === "function") continue;
		const canonical = target[descriptor.method];
		if (typeof canonical !== "function") continue;
		Object.defineProperty(target, descriptor.implementation, {
			configurable: true,
			value: (...args: unknown[]) => Reflect.apply(canonical, service, args),
		});
	}
	return service;
}

function remoteServiceContext() {
	const context = state.context;
	return {
		get(name: string): unknown {

			const current = context?.get(name);
			const definition = deepSeekCapabilityDefinitions.find((entry) => entry.serviceKey === name);
			if (current !== undefined) return definition ? ensureCapabilityServiceAliases(current, definition) : current;
			const remotes = context?.get("dshRemotes") as Record<string, unknown> | undefined;
			if (!definition || !remotes) return undefined;
			return capabilityFallbackService(definition, remotes);
		},
	};
}

async function restoreDeepSeekCapabilityServices(captured = new Map<string, unknown>()): Promise<void> {
	if (!state.loader || !state.context) return;
	for (const [id, serviceKey, packageName] of deepSeekCapabilityEntries) {
		if (state.context.get(serviceKey) === undefined) {
			const service = captured.get(serviceKey);
			if (service !== undefined) {
				state.context.set(serviceKey, service);
			} else if (state.loader.list().some((entry) => entry.id === id)) {
				await state.loader.reload(id);
			}
		}
		if (state.context.get(serviceKey) === undefined) {
			const definition = deepSeekCapabilityDefinitions.find((entry) => entry.serviceKey === serviceKey);
			const remotes = state.context.get("dshRemotes") as Record<string, unknown> | undefined;
			const fallback = definition && remotes ? capabilityFallbackService(definition, remotes) : undefined;
			if (fallback) state.context.set(serviceKey, fallback);
		}
		await restoreRemoteService(serviceKey, packageName);
	}
}

async function ensureTypertReady(): Promise<void> {
	if (!state.context || !state.loader) return;
	await state.context.events.flush();
	if (state.context.get("typert") !== undefined) return;
	const entry = state.loader.list().find((item) => item.id === "app-dsh-typert");
	if (entry?.state === "loaded") {
		await state.loader.reload(entry.id);
		await state.context.events.flush();
	}
	if (state.context.get("typert") === undefined) {
		const service = new DeepSeekTypertService(state.context);
		state.context.set("typert", service);
	}
	if (state.context.get("typert") === undefined) throw new Error("app-typert: registry is unavailable");
}

async function restoreRemoteService(serviceKey: string, packageName: string): Promise<void> {
	if (!state.context) return;
	const remote = deepSeekCapabilityRemote(packageName);
	if (!remote) return;
	state.remoteDispatcher.unregister(remote.package);
	try {
		state.remoteDispatcher.register(remote, remoteServiceContext());
	} catch (error) {
		if (error instanceof Error && /service-unavailable/i.test(error.message)) {
			const service = state.context.get(serviceKey);
			if (service && typeof service === "object") {
				state.context.set(serviceKey, service);
				state.remoteDispatcher.register(remote, remoteServiceContext());
				return;
			}
		}
		throw error;
	}
}

function transitionDshGoal(
	goal: { id: string; revision: number; objective: string; phase: string; activation: "armed" | "disarmed"; blockedReason?: { code: string; message: string } } | undefined,
	ref: { id?: string; revision?: number },
	phase: string,
): unknown {
	if (!goal || goal.id !== ref?.id || goal.revision !== ref?.revision) throw new Error("goal revision conflict");
	goal.revision += 1;
	goal.phase = phase;
	goal.activation = phase === "active" ? "armed" : "disarmed";
	if (phase !== "blocked") delete goal.blockedReason;
	return { ...goal };
}

async function listDshFileReferences(root: string, query: string): Promise<Array<{ path: string; kind: "file" | "directory" }>> {
	const normalizedRoot = resolve(root);
	const normalizedQuery = query.replaceAll("\\", "/").replace(/^\/+/, "").toLowerCase();
	const result: Array<{ path: string; kind: "file" | "directory" }> = [];
	const visit = async (absolute: string, relativePath: string, depth: number): Promise<void> => {
		if (depth > 8 || result.length >= 200) return;
		let entries;
		try { entries = await readdir(absolute, { withFileTypes: true }); } catch { return; }
		for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
			if (entry.name === ".git" || entry.name === "node_modules" || entry.name === ".pi") continue;
			const nextRelative = relativePath ? `${relativePath}/${entry.name}` : entry.name;
			if (normalizedQuery && !nextRelative.toLowerCase().startsWith(normalizedQuery) && !nextRelative.toLowerCase().includes(normalizedQuery)) continue;
			result.push({ path: nextRelative, kind: entry.isDirectory() ? "directory" : "file" });
			if (entry.isDirectory()) await visit(join(absolute, entry.name), nextRelative, depth + 1);
			if (result.length >= 200) return;
		}
	};
	await visit(normalizedRoot, "", 0);
	return result;
}

async function listNinsorWorkspaces() {
	const sessions = await listAllNinsorSessions();
	const byCwd = new Map<string, { sessionCount: number; lastTitle?: string; modified: number }>();
	for (const entry of sessions) {
		const cwd = entry.cwd || defaultAgentWorkspaceDir();
		const current = byCwd.get(cwd);
		const modified = entry.modified.getTime();
		if (!current) byCwd.set(cwd, { sessionCount: 1, lastTitle: entry.name ?? entry.firstMessage?.slice(0, 80), modified });
		else {
			current.sessionCount += 1;
			if (modified > current.modified) { current.lastTitle = entry.name ?? entry.firstMessage?.slice(0, 80); current.modified = modified; }
		}
	}
	return [...byCwd.entries()].map(([cwd, value]) => ({ cwd, sessionCount: value.sessionCount, lastTitle: value.lastTitle }));
}

function workspaceRegistry(): WorkspaceRegistryContext | undefined {
	return state.context?.get("workspaceRegistry") as WorkspaceRegistryContext | undefined;
}

async function waitForWorkspaceRegistry(timeoutMs = 500): Promise<WorkspaceRegistryContext | undefined> {
	const existing = workspaceRegistry();
	if (existing) return existing;
	const pendingInit = getInitialisationPromise();
	if (pendingInit) {
		await Promise.race([
			pendingInit.catch(() => undefined),
			new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
		]);
		const afterInit = workspaceRegistry();
		if (afterInit) return afterInit;
	}
	return workspaceRegistry();
}

type DirectWorkspaceRecord = {
	path: string;
	title: string;
	sessionIds: string[];
	createdAt: string;
	updatedAt: string;
};

type DirectWorkspaceDocument = {
	order: string[];
	records: Record<string, DirectWorkspaceRecord>;
	archivedSessionIds: string[];
};

function directWorkspaceStorePath(): string {
	return join(agentHome(), "dsh-workspaces.json");
}

function deriveWorkspaceTitle(pathValue: string, title?: string): string {
	if (title !== undefined) {
		const normalized = title.trim();
		if (!normalized) throw new WorkspaceTitleInvalidError();
		return normalized;
	}
	const normalized = pathValue.replace(/[\\/]$/u, "");
	const separator = Math.max(normalized.lastIndexOf("/"), normalized.lastIndexOf("\\"));
	const derived = normalized.slice(separator + 1);
	return derived || normalized || pathValue || "/";
}

async function readDirectWorkspaceDoc(): Promise<DirectWorkspaceDocument> {
	try {
		const parsed = JSON.parse(await readFile(directWorkspaceStorePath(), "utf8")) as Partial<DirectWorkspaceDocument>;
		const records = parsed.records && typeof parsed.records === "object" ? parsed.records : {};
		const order = Array.isArray(parsed.order)
			? parsed.order.filter((id): id is string => typeof id === "string" && Boolean(records[id]))
			: Object.keys(records);
		return {
			order,
			records: records as Record<string, DirectWorkspaceRecord>,
			archivedSessionIds: Array.isArray(parsed.archivedSessionIds)
				? parsed.archivedSessionIds.filter((id): id is string => typeof id === "string")
				: [],
		};
	} catch {
		return { order: [], records: {}, archivedSessionIds: [] };
	}
}

async function writeDirectWorkspaceDoc(doc: DirectWorkspaceDocument): Promise<void> {
	const filename = directWorkspaceStorePath();
	await mkdir(dirname(filename), { recursive: true });
	const temporary = `${filename}.${process.pid}.${Date.now()}.tmp`;
	await writeFile(temporary, JSON.stringify(doc, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
	await rename(temporary, filename);
}

function buildDirectProjection(id: string, record: DirectWorkspaceRecord, archivedSessionIds: readonly string[], sessionCount = 0, sessionIds: readonly string[] = record.sessionIds, lastTitle?: string): WorkspaceProjection {
	return {
		workspaceId: id,
		cwd: record.path,
		path: record.path,
		title: record.title,
		sessionCount,
		sessionIds,
		createdAt: record.createdAt,
		updatedAt: record.updatedAt,
		...(lastTitle ? { lastTitle } : {}),
		archivedSessionIds: [...archivedSessionIds],
	};
}

async function listWorkspaces(): Promise<WorkspaceProjection[]> {
	const registry = await waitForWorkspaceRegistry();
	if (registry) {
		await registry.ready();
	}
	const sessionEntries = await listAllNinsorSessions();
	const archivedList = registry ? registry.archivedSessionIds : (await readDirectWorkspaceDoc()).archivedSessionIds;
	const archived = new Set(archivedList);
	const byCwd = new Map<string, { lastTitle?: string; modified: number }>();
	const sessionsByPath = new Map<string, typeof sessionEntries>();
	for (const session of sessionEntries) {
		const cwd = session.cwd || "";
		let bucket = sessionsByPath.get(cwd);
		if (!bucket) {
			bucket = [];
			sessionsByPath.set(cwd, bucket);
		}
		bucket.push(session);
		const key = cwd || defaultAgentWorkspaceDir();
		const modified = session.modified.getTime();
		const current = byCwd.get(key);
		if (!current || modified > current.modified) {
			byCwd.set(key, { lastTitle: session.name ?? session.firstMessage?.slice(0, 80), modified });
		}
	}
	if (!registry) {
		const doc = await readDirectWorkspaceDoc();
		return doc.order
			.map((id) => {
				const rec = doc.records[id];
				if (!rec) return null;
				const discoveredEntry = byCwd.get(rec.path);
				const cwdSessions = sessionsByPath.get(rec.path) ?? [];
				const sessionIds = cwdSessions.filter((s) => !archived.has(s.id)).map((s) => s.id);
				return buildDirectProjection(id, rec, doc.archivedSessionIds, sessionIds.length, sessionIds, discoveredEntry?.lastTitle);
			})
			.filter((item): item is WorkspaceProjection => Boolean(item));
	}
	return registry.list().map((workspace) => {
		const discoveredEntry = byCwd.get(workspace.path);
		const cwdSessions = sessionsByPath.get(workspace.path) ?? [];
		const sessionIds = cwdSessions
			.filter((session) => !archived.has(session.id))
			.map((session) => session.id);
		return {
			workspaceId: workspace.id,
			cwd: workspace.path,
			path: workspace.path,
			title: workspace.title,
			sessionCount: sessionIds.length,
			sessionIds,
			createdAt: workspace.createdAt,
			updatedAt: workspace.updatedAt,
			lastTitle: discoveredEntry?.lastTitle,
			archivedSessionIds: [...registry.archivedSessionIds],
		};
	});
}

async function createWorkspace(path: string, title?: string): Promise<{ workspace: WorkspaceProjection; created: boolean }> {
	const registry = await waitForWorkspaceRegistry();
	if (!registry) {
		let canonical: string;
		try {
			canonical = await realpath(path);
			if (!(await stat(canonical)).isDirectory()) throw new Error("path is not a directory");
		} catch (error) {
			throw new WorkspaceInvalidPathError(path, error);
		}
		const doc = await readDirectWorkspaceDoc();
		const existingId = doc.order.find((id) => doc.records[id]?.path === canonical);
		if (existingId && doc.records[existingId]) {
			return {
				workspace: buildDirectProjection(existingId, doc.records[existingId]!, doc.archivedSessionIds),
				created: false,
			};
		}
		const id = randomUUID();
		const now = new Date().toISOString();
		const record: DirectWorkspaceRecord = {
			path: canonical,
			title: deriveWorkspaceTitle(canonical, title),
			sessionIds: [],
			createdAt: now,
			updatedAt: now,
		};
		doc.records[id] = record;
		doc.order = [id, ...doc.order];
		await writeDirectWorkspaceDoc(doc);
		return {
			workspace: buildDirectProjection(id, record, doc.archivedSessionIds),
			created: true,
		};
	}
	const existing = await registry.resolveByPath(path);
	const workspace = existing ?? await registry.create(path, title);
	const projection = (await listWorkspaces()).find((entry) => entry.workspaceId === workspace.id) ?? {
		workspaceId: workspace.id,
		cwd: workspace.path,
		path: workspace.path,
		title: workspace.title,
		sessionCount: workspace.sessionIds.length,
		sessionIds: [...workspace.sessionIds],
		createdAt: workspace.createdAt,
		updatedAt: workspace.updatedAt,
		archivedSessionIds: [...registry.archivedSessionIds],
	};
	return { workspace: projection, created: existing === undefined };
}

async function renameWorkspace(id: string, title: string): Promise<WorkspaceProjection> {
	const registry = await waitForWorkspaceRegistry();
	if (!registry) {
		const doc = await readDirectWorkspaceDoc();
		const rec = doc.records[id];
		if (!rec) throw new WorkspaceOrderInvalidError(id as DeepSeekWorkspaceId);
		const updated: DirectWorkspaceRecord = {
			...rec,
			title: deriveWorkspaceTitle(rec.path, title),
			updatedAt: new Date().toISOString(),
		};
		doc.records[id] = updated;
		await writeDirectWorkspaceDoc(doc);
		return buildDirectProjection(id, updated, doc.archivedSessionIds);
	}
	const workspace = registry.get(id as DeepSeekWorkspaceId);
	if (!workspace) throw new WorkspaceOrderInvalidError(id as DeepSeekWorkspaceId);
	await workspace.setTitle(title);
	return (await listWorkspaces()).find((entry) => entry.workspaceId === id)!;
}

async function deleteWorkspace(id: string): Promise<boolean> {
	const registry = await waitForWorkspaceRegistry();
	if (!registry) {
		const doc = await readDirectWorkspaceDoc();
		if (!doc.records[id]) throw new WorkspaceOrderInvalidError(id as DeepSeekWorkspaceId);
		delete doc.records[id];
		doc.order = doc.order.filter((entry) => entry !== id);
		await writeDirectWorkspaceDoc(doc);
		return true;
	}
	const deleted = await registry.delete(id as DeepSeekWorkspaceId);
	if (!deleted) throw new WorkspaceOrderInvalidError(id as DeepSeekWorkspaceId);
	return true;
}

async function insertWorkspaceBefore(id: string, beforeId?: string): Promise<string[]> {
	const registry = await waitForWorkspaceRegistry();
	if (!registry) {
		const doc = await readDirectWorkspaceDoc();
		if (!doc.records[id]) throw new WorkspaceOrderInvalidError(id as DeepSeekWorkspaceId);
		if (beforeId !== undefined && !doc.records[beforeId]) throw new WorkspaceOrderInvalidError(beforeId as DeepSeekWorkspaceId);
		if (beforeId !== id) {
			const remaining = doc.order.filter((entry) => entry !== id);
			const index = beforeId === undefined ? remaining.length : remaining.indexOf(beforeId);
			doc.order = [...remaining.slice(0, index), id, ...remaining.slice(index)];
			await writeDirectWorkspaceDoc(doc);
		}
		return doc.order;
	}
	return (await registry.insertBefore(id as DeepSeekWorkspaceId, beforeId as DeepSeekWorkspaceId | undefined)).map(String);
}

async function insertWorkspaceSessionBefore(id: string, sessionId: string, beforeSessionId?: string): Promise<WorkspaceProjection> {
	const registry = await waitForWorkspaceRegistry();
	const workspace = registry?.get(id as DeepSeekWorkspaceId);
	if (!workspace) throw new WorkspaceOrderInvalidError(id as DeepSeekWorkspaceId);
	await workspace.insertSessionBefore(sessionId, beforeSessionId);
	return (await listWorkspaces()).find((entry) => entry.workspaceId === id)!;
}

async function archiveWorkspaceSession(sessionId: string, archived = true): Promise<string[]> {
	const registry = await waitForWorkspaceRegistry();
	if (!registry) throw new Error("dsh-workspace: registry is unavailable");
	return [...await registry.archiveSession(sessionId, archived)];
}

async function bindCurrentSessionToTenant(): Promise<void> {
	try {
		const bridge = getWorkerMainBridge();
		const status = (bridge ? createWorkerCasdoorAuthAdapter(bridge) : casdoorAuth).status();
		const tenantId = status.config.configured ? status.tenantContext.activeTenantId : undefined;
		const sessionId = state.session?.sessionId;
		if (!tenantId || !sessionId) return;
		if (state.sessionTenantBindings?.has(sessionId)) return;
		if (!state.sessionTenantBindings) state.sessionTenantBindings = new Map();
		state.sessionTenantBindings.set(sessionId, {
			tenantId,
			subject: status.identity?.subject ?? '',
			boundAt: new Date().toISOString(),
		});
	} catch (error) {
		console.error("[app] bindCurrentSessionToTenant failed", error);
	}
}

export {
	 
	captureDeepSeekCapabilityServices,
	capabilityFallbackService,
	ensureCapabilityServiceAliases,
	remoteServiceContext,
	restoreDeepSeekCapabilityServices,
	ensureTypertReady,
	restoreRemoteService,
	transitionDshGoal,
	listDshFileReferences,
	 
	listNinsorWorkspaces,
	workspaceRegistry,
	listWorkspaces,
	createWorkspace,
	renameWorkspace,
	deleteWorkspace,
	insertWorkspaceBefore,
	insertWorkspaceSessionBefore,
	archiveWorkspaceSession,
	 
	bindCurrentSessionToTenant,
};
