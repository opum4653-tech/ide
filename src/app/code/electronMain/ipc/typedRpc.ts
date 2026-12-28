/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { clipboard, dialog } from "electron";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { product } from "@app/product";
import { validateRpcRequestPayload, type ClientRequest } from "@app/pluginHost";
import type { DeepSeekConnectionDispatchContext } from "../../../platform/agent/node/process/agentService";
import { remoteRequestFromHarnessRequest } from "../localServer/serverRemoteRequest";
import { describeTypertCatalog } from "../../../platform/agent/node/extensions/typertCatalog";
import { paginateHistoryEntries as paginateHistory } from "../../../platform/agent/node/sessions/pagination";
import { captureMediaParts } from "../../../platform/agent/node/sessions/mediaLibrary";
import {
	addSkill,
	forkSession,
	mcpConfigRead,
	mcpDelete,
	mcpList,
	mcpToggle,
	mcpUpsert,
	removeSkill,
	searchSessions,
	toggleSkill,
} from "../../../platform/agent/node/extensions/extensionResources";
import { agentHost, ensureAgentHostLoaded } from "./agent/agentHostProxy";
import {
	dispatchCapabilityCollaboration,
	dispatchCapabilityCollaborationAdmin,
	dispatchCapabilityEmail,
	dispatchCapabilitySnapshot,
} from "./typedRpcCapabilities";
import {
	absolutePath,
	assertPolicySkillUploadAllowed,
	enumValue,
	httpUrl,
	modelId,
	normalizePromptContent,
	optionalFiniteInteger,
	providerId,
	recordValue,
	requiredBoolean,
	requiredString,
	stringValue,
	type RecordValue,
} from "./validation";

function rpcPayload(value: unknown): RecordValue {
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("RPC payload must be an object");
	return value as RecordValue;
}

async function harnessDirectoryListing(requestedPath?: string): Promise<{ path: string; home: string; crumbs: Array<{ name: string; path: string; hidden: false }>; entries: Array<{ name: string; path: string; hidden: boolean }>; truncated: boolean }> {
	const { shellFsHandlers } = await import("@app/fsFsLocal");
	const home = homedir();
	const path = requestedPath === undefined ? home : absolutePath(requestedPath, "path");
	const rows = await shellFsHandlers.listDir(path, home, 2001);
	const entries = rows.filter((entry) => entry.kind === "directory").slice(0, 2000).map((entry) => ({ name: entry.name, path: entry.path, hidden: entry.name.startsWith(".") }));
	const relativePath = relative(home, path);
	const crumbs: Array<{ name: string; path: string; hidden: false }> = [];
	let current = home;
	crumbs.push({ name: home.split(/[\\/]/).pop() || home, path: home, hidden: false });
	if (relativePath && relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath)) {
		for (const segment of relativePath.split(/[\\/]/).filter(Boolean)) {
			current = join(current, segment);
			crumbs.push({ name: segment, path: current, hidden: false });
		}
	}
	return { path, home, crumbs, entries, truncated: rows.length > 2000 };
}

export async function dispatchTypedRpc(request: ClientRequest, source: "renderer" | "harness" = "renderer"): Promise<unknown> {
	validateRpcRequestPayload(request.method, request.payload);
	const payload = rpcPayload(request.payload);

	await ensureAgentHostLoaded();
	switch (request.method) {
		case "host.describe":
			return { product: product.nameShort, runtime: "pi", pluginHost: "app" };
		case "host.pickDirectory": {
			const result = await dialog.showOpenDialog({ properties: ["openDirectory", "createDirectory"] });
			return { path: result.canceled ? null : result.filePaths[0] ?? null };
		}
		case "host.listDirectory":
			return harnessDirectoryListing(typeof payload.path === "string" ? payload.path : undefined);
		case "host.createDirectory": {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			const name = requiredString(payload.name, "name");
			if (name === "." || name === ".." || /[\\/]/.test(name)) throw new Error("name must be a single path segment");
			return { path: await shellFsHandlers.makeDirectory(name, absolutePath(payload.path, "path")) };
		}
		case "host.openPath": {
			const { shellFsHandlers } = await import("@app/fsFsLocal");
			await shellFsHandlers.openPath(requiredString(payload.path, "path"), homedir());
			return { opened: true };
		}
		case "typert.catalog": {
			await agentHost.waitUntilReady();
			await agentHost.ensureTypertReady();
			const typert = agentHost.getContext()?.get("typert") as Parameters<typeof describeTypertCatalog>[0] | undefined;
			if (!typert?.listPackages || !typert.list || !typert.toJSONSchema) {
				throw Object.assign(new Error("Typert catalog is unavailable"), { code: "service-unavailable" });
			}
			return describeTypertCatalog(typert);
		}
		case "plugin.snapshot":
			return agentHost.pluginSnapshot();
		case "deepseek-cordis.snapshot":
			await agentHost.waitUntilReady();
			return agentHost.deepSeekCordisSnapshot();
		case "deepseek-pi.describe":
			return agentHost.deepSeekNinsorBridgeDescription();
		case "deepseek-cordis.invoke":
			return agentHost.invokeDeepSeekCordis({
				service: requiredString(payload.service, "service"),
				method: requiredString(payload.method, "method"),
				...(payload.args === undefined ? {} : { args: payload.args as readonly unknown[] | Record<string, unknown> }),
				...(payload.parameters === undefined ? {} : { parameters: payload.parameters as string[] }),
			});
		case "session.list":
			return { items: await agentHost.listSessions(typeof payload.cwd === "string" && payload.cwd.trim() ? payload.cwd : agentHost.getCwd()) };
		case "session.search": {
			const limit = typeof payload.limit === "number" ? Math.max(1, Math.min(payload.limit, 200)) : 50;
			const items = await searchSessions(requiredString(payload.query, "query"), typeof payload.cwd === "string" ? payload.cwd : undefined, limit + 1);
			return { items: items.slice(0, limit), hasMore: items.length > limit };
		}
		case "session.fork": {
			const sessionId = requiredString(payload.sessionId, "sessionId");
			const sessionIdResult = await forkSession(sessionId, typeof payload.cwd === "string" ? payload.cwd : undefined, typeof payload.atSeq === "number" ? payload.atSeq : undefined);
			return { sessionId: sessionIdResult };
		}
		case "session.rename": {
			const sessionId = requiredString(payload.sessionId, "sessionId");
			const title = requiredString(payload.title, "title");
			const cwd = typeof payload.cwd === "string" && payload.cwd.trim() ? payload.cwd : agentHost.getCwd();
			await agentHost.renameSession(sessionId, title, cwd);
			return { title };
		}
		case "session.create":
			return agentHost.newSession(
				typeof payload.workspaceId === "string"
					? ((await agentHost.listWorkspaces() as any[]).find((workspace: any) => workspace?.workspaceId === payload.workspaceId)?.path ?? agentHost.getCwd())
					: typeof payload.cwd === "string" && payload.cwd.trim() ? payload.cwd : agentHost.getCwd(),
				typeof payload.modelId === "string" && payload.modelId.trim() ? payload.modelId : undefined,
			);
		case "subagent.list": {
			const parentSessionId = requiredString(payload.parentSessionId, "parentSessionId");
			return { entries: await agentHost.listSubagentChildren(parentSessionId), parentAvailable: Boolean(agentHost.getSession(parentSessionId)) };
		}
		case "subagent.history": {
			const parentSessionId = requiredString(payload.parentSessionId, "parentSessionId");
			const childSessionId = requiredString(payload.childSessionId, "childSessionId");
			const mode = enumValue(payload.mode, "mode", ["one-shot", "continuable"] as const);
			const beforeSeq = typeof payload.beforeSeq === "number" ? payload.beforeSeq : undefined;
			const maxMessages = typeof payload.maxMessages === "number" ? payload.maxMessages : undefined;
			const result = await agentHost.subagentHistory(parentSessionId, childSessionId, mode, beforeSeq, maxMessages);
			return { events: result.entries, hasMore: result.hasMore };
		}
		case "subagent.prompt": {
			const parentSessionId = requiredString(payload.parentSessionId, "parentSessionId");
			const childSessionId = requiredString(payload.childSessionId, "childSessionId");
			const content = normalizePromptContent(payload.content);
			return agentHost.promptSubagent(parentSessionId, childSessionId, content);
		}
		case "subagent.interrupt": {
			const parentSessionId = requiredString(payload.parentSessionId, "parentSessionId");
			const childSessionId = requiredString(payload.childSessionId, "childSessionId");
			return agentHost.interruptSubagent(parentSessionId, childSessionId);
		}
		case "agent.event-log": {
			const sessionId = payload.sessionId === undefined ? undefined : requiredString(payload.sessionId, "sessionId");
			const sinceSequence = payload.sinceSequence === undefined ? undefined : optionalFiniteInteger(payload.sinceSequence, "sinceSequence", 0, 0, Number.MAX_SAFE_INTEGER);
			const limit = payload.limit === undefined ? 2000 : optionalFiniteInteger(payload.limit, "limit", 2000, 1, 2000);
			return agentHost.pluginEvents({
				...(sessionId === undefined ? {} : { sessionId }),
				...(sinceSequence === undefined ? {} : { sinceSequence }),
				limit,
			});
		}
		case "agent.extensions-reload":
			return agentHost.reloadNinsorExtensions();
		case "pi.extensions.reload":
			return { extensions: await agentHost.reloadNinsorExtensions() };
		case "session.history": {
			const sessionId = requiredString(payload.sessionId, "sessionId");
			const beforeSeq = typeof payload.beforeSeq === "number" ? payload.beforeSeq : undefined;
			const maxMessages = typeof payload.maxMessages === "number" ? payload.maxMessages : undefined;
			const projections = async () => beforeSeq === undefined ? { projections: await agentHost.sessionProjectionBaseline(sessionId) } : {};
			const query = agentHost.getContext()?.get("sessionQuery") as { listEvents?: (id: string) => Promise<unknown[]> } | undefined;
			if (query?.listEvents) {
				const page = paginateHistory(await query.listEvents(sessionId) as Array<Record<string, unknown>>, beforeSeq, maxMessages);
				return { ...page, ...(await projections()) };
			}
			const eventLog = agentHost.getContext()?.get("eventLog") as { list?: (query?: unknown) => unknown[] } | undefined;
			const page = paginateHistory((eventLog?.list?.({ sessionId }) ?? []) as Array<Record<string, unknown>>, beforeSeq, maxMessages);
			return { ...page, ...(await projections()) };
		}
		case "session.attachment": {
			const sessionId = requiredString(payload.sessionId, "sessionId");
			const attachmentId = requiredString(payload.attachmentId, "attachmentId");
			return agentHost.readSessionAttachment(sessionId, attachmentId).then(({ attachment, data }) => ({ attachment, data: Buffer.from(data).toString("base64") }));
		}
		case "session.updateQueue": {
			const action = recordValue(payload.action, "action");
			const kind = enumValue(action.kind, "action.kind", ["edit", "remove", "steer"] as const);
			const normalized = kind === "remove" || kind === "steer"
				? { kind }
				: { kind, content: normalizePromptContent(action.content) };
			return agentHost.updateSessionQueue(requiredString(payload.sessionId, "sessionId"), requiredString(payload.itemId, "itemId"), normalized);
		}
		case "session.surface": {
			const service = agentHost.getContext()?.get("sessionQuery") as { readSurface?: (id: string) => Promise<unknown> } | undefined;
			if (!service?.readSurface) throw Object.assign(new Error("session surface is unavailable"), { code: "service-unavailable" });
			return service.readSurface(requiredString(payload.sessionId, "sessionId"));
		}
		case "session.traceEvent": {
			const service = agentHost.getContext()?.get("sessionQuery") as { traceEvent?: (request: { sessionId: string; seq: number }) => Promise<unknown> } | undefined;
			if (!service?.traceEvent) throw Object.assign(new Error("session event trace is unavailable"), { code: "service-unavailable" });
			const seq = payload.seq;
			if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) throw new Error("seq must be a non-negative integer");
			return service.traceEvent({ sessionId: requiredString(payload.sessionId, "sessionId"), seq });
		}
		case "session.readEvent": {
			const service = agentHost.getContext()?.get("sessionQuery") as { readEvent?: (request: { sessionId: string; seq: number; before?: number; after?: number }) => Promise<unknown> } | undefined;
			if (!service?.readEvent) throw Object.assign(new Error("session event read is unavailable"), { code: "service-unavailable" });
			const seq = payload.seq;
			if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) throw new Error("seq must be a non-negative integer");
			const before = payload.before;
			const after = payload.after;
			return service.readEvent({ sessionId: requiredString(payload.sessionId, "sessionId"), seq, before: typeof before === "number" ? before : undefined, after: typeof after === "number" ? after : undefined });
		}
		case "session.prompt": {
			const sessionId = requiredString(payload.sessionId, "sessionId");
			if (!agentHost.getSession(sessionId)) throw Object.assign(new Error(`session not found: ${sessionId}`), { code: "session-not-found" });
			const content = Array.isArray(payload.content)
				? payload.content as Array<{ type: "text" | "image"; text?: string; mediaType?: string; data?: string; name?: string }>
				: [{ type: "text" as const, text: requiredString(payload.text, "text") }];
			void captureMediaParts(content, "upload", sessionId);
			const result = await agentHost.promptContent(
				content.map((part) => part.type === "text"
					? { type: "text", text: requiredString(part.text, "content.text") }
					: { type: "image", mediaType: requiredString(part.mediaType, "content.mediaType"), data: requiredString(part.data, "content.data"), ...(part.name === undefined ? {} : { name: requiredString(part.name, "content.name") }) }),
				payload.mode === "steer" ? "steer" : "queue",
				{ sessionId },
			);
			return { accepted: true, ...(result ?? {}) };
		}
		case "session.cancel": {
			const sessionId = requiredString(payload.sessionId, "sessionId");
			if (!agentHost.getSession(sessionId)) throw Object.assign(new Error(`session not found: ${sessionId}`), { code: "session-not-found" });
			await agentHost.abort({ sessionId });
			return { accepted: true };
		}
		case "session.selectModel": {
			const sessionId = requiredString(payload.sessionId, "sessionId");
			if (!agentHost.getSession(sessionId)) throw Object.assign(new Error(`session not found: ${sessionId}`), { code: "session-not-found" });
			await agentHost.setModel(requiredString(payload.modelId, "modelId"), { sessionId });
			return { accepted: true };
		}
		case "llm.providers": {
			const catalog = await agentHost.providerCatalog();
			return { providers: catalog.providers };
		}
		case "llm.models": {
			const catalog = await agentHost.providerCatalog();
			return { groups: catalog.providers.map((provider: { id: string; label?: string }) => ({ provider: provider.id, name: provider.label ?? provider.id, models: catalog.models.filter((model: { providerId: string }) => model.providerId === provider.id) })), failures: [] };
		}
		case "capability.providers": {
			const action = enumValue(payload.action, "action", ["catalog", "save-provider", "save-model", "delete-provider", "delete-model"] as const);
			if (action === "catalog") return agentHost.providerCatalog();
			if (action === "save-provider") {
				const provider = recordValue(payload.provider, "provider");
				await agentHost.saveProvider({
					...provider,
					id: providerId(provider.id),
					providerKind: requiredString(provider.providerKind, "providerKind"),
					...(provider.label === undefined ? {} : { label: requiredString(provider.label, "label") }),
					...(provider.apiKey === undefined ? {} : { apiKey: requiredString(provider.apiKey, "apiKey") }),
					...(provider.baseUrl === undefined ? {} : { baseUrl: httpUrl(provider.baseUrl, "baseUrl") }),
					...(provider.apiBackend === undefined ? {} : { apiBackend: enumValue(provider.apiBackend, "apiBackend", ["messages", "responses", "chat_completions"] as const) }),
					...(provider.authScheme === undefined ? {} : { authScheme: enumValue(provider.authScheme, "authScheme", ["bearer", "x_api_key"] as const) }),
				});
				return agentHost.providerCatalog();
			}
			if (action === "save-model") {
				const model = recordValue(payload.model, "model");
				await agentHost.saveModel({
					...model,
					providerId: providerId(model.providerId),
					modelId: modelId(model.modelId),
					...(model.name === undefined ? {} : { name: requiredString(model.name, "name") }),
				});
				return agentHost.providerCatalog();
			}
			if (action === "delete-provider") {
				await agentHost.deleteProvider(providerId(payload.id));
				return agentHost.providerCatalog();
			}
			await agentHost.deleteModel(providerId(payload.providerId), modelId(payload.modelId));
			return agentHost.providerCatalog();
		}
		case "capability.skills": {
			const action = enumValue(payload.action, "action", ["list", "toggle", "add", "remove"] as const);
			if (action === "list") return agentHost.listSkills(typeof payload.cwd === "string" ? payload.cwd : agentHost.getCwd());
			if (action === "toggle") return toggleSkill(requiredString(payload.name, "name"), requiredBoolean(payload.enabled, "enabled"));
			if (action === "add") {
				await assertPolicySkillUploadAllowed();
				return addSkill(requiredString(payload.path, "path"), typeof payload.cwd === "string" ? absolutePath(payload.cwd, "cwd") : agentHost.getCwd());
			}
			return removeSkill(requiredString(payload.path, "path"), typeof payload.cwd === "string" ? absolutePath(payload.cwd, "cwd") : agentHost.getCwd());
		}
		case "capability.mcp": {
			const action = enumValue(payload.action, "action", ["list", "status", "upsert", "toggle", "delete", "config-read"] as const);
			if (action === "list") return mcpList(agentHost.getCwd());
			if (action === "status") return agentHost.mcpStatus();
			if (action === "config-read") return mcpConfigRead(agentHost.getCwd());
			const name = requiredString(payload.name ?? recordValue(payload.server, "server").name, "name");
			if (action === "upsert") {
				const server = recordValue(payload.server, "server");
				await mcpUpsert(name, server, agentHost.getCwd());
			} else if (action === "toggle") {
				await mcpToggle(name, requiredBoolean(payload.enabled, "enabled"), agentHost.getCwd());
			} else {
				await mcpDelete(name, agentHost.getCwd());
			}
			await agentHost.reloadMcp();
			return mcpList(agentHost.getCwd());
		}
		case "capability.plugins": {
			const action = enumValue(payload.action, "action", ["list", "inventory", "readiness", "reload", "set-enabled"] as const);
			if (action === "list") return agentHost.listPlugins();
			if (action === "inventory") return agentHost.pluginInventory();
			if (action === "readiness") return agentHost.pluginReadiness();
			const id = requiredString(payload.id, "id");
			if (action === "reload") return agentHost.reloadPlugin(id);
			return agentHost.setPluginEnabled(id, requiredBoolean(payload.enabled, "enabled"));
		}
		case "capability.teams": {
			const action = enumValue(payload.action, "action", ["create", "status", "delete"] as const);
			const { teamToolsHandlers } = await import("@app/teamTeam");
			if (action === "create") return teamToolsHandlers.create(requiredString(payload.goal, "goal"), payload.size === undefined ? "small" : enumValue(payload.size, "size", ["small", "medium", "large"] as const));
			const id = requiredString(payload.id, "id");
			return action === "status" ? teamToolsHandlers.status(id) : teamToolsHandlers.delete(id);
		}
		case "capability.snapshot":
			return dispatchCapabilitySnapshot(payload);
		case "capability.email":
			return dispatchCapabilityEmail(payload, source);
		case "capability.collaboration":
			return dispatchCapabilityCollaboration(payload);
		case "capability.collaboration-admin":
			return dispatchCapabilityCollaborationAdmin(payload);
		case "capability.clipboard": {
			const action = enumValue(payload.action, "action", ["read", "write"] as const);
			if (action === "read") return clipboard.readText();
			clipboard.writeText(stringValue(payload.text, "text"));
			return { written: true as const };
		}
		case "capability.permission": {
			const { agentPermissionBridge: permissionHandlers } = await import("../../../platform/agent/node/permissions/agentPermissionBridge");
			const action = enumValue(payload.action, "action", ["mode", "rules"] as const);
			if (action === "mode") return permissionHandlers.readMode();
			return permissionHandlers.readRules();
		}
		case "workspace.list":
			return { items: await agentHost.listWorkspaces() };
		case "workspace.create":
			return agentHost.createWorkspace(absolutePath(payload.path, "path"), payload.title === undefined ? undefined : requiredString(payload.title, "title"));
		case "workspace.rename":
			return { workspace: await agentHost.renameWorkspace(requiredString(payload.workspaceId, "workspaceId"), requiredString(payload.title, "title")) };
		case "workspace.delete":
			return { deleted: await agentHost.deleteWorkspace(requiredString(payload.workspaceId, "workspaceId")) };
		case "workspace.insertBefore":
			return { workspaceIds: await agentHost.insertWorkspaceBefore(requiredString(payload.workspaceId, "workspaceId"), payload.beforeWorkspaceId === undefined ? undefined : requiredString(payload.beforeWorkspaceId, "beforeWorkspaceId")) };
		case "workspace.insertSessionBefore":
			return { workspace: await agentHost.insertWorkspaceSessionBefore(requiredString(payload.workspaceId, "workspaceId"), requiredString(payload.sessionId, "sessionId"), payload.beforeSessionId === undefined ? undefined : requiredString(payload.beforeSessionId, "beforeSessionId")) };
		case "workspace.archiveSession":
			return { archivedSessionIds: await agentHost.archiveWorkspaceSession(requiredString(payload.sessionId, "sessionId"), payload.archived === undefined ? true : Boolean(payload.archived)) };
		case "remote.invoke":
			return agentHost.invokeRemote(payload);
		default:
			throw Object.assign(new Error(`RPC method is unavailable: ${request.method}`), { code: "method-unavailable" });
	}
}

export async function dispatchHarnessRpc(request: ClientRequest, context: DeepSeekConnectionDispatchContext = { authority: "loopback" }): Promise<unknown> {
	try {
		return await dispatchTypedRpc(request, "harness");
	} catch (error) {
		if (!(error instanceof Error) || !/RPC method is unavailable/.test(error.message)) throw error;
		const connection = await agentHost.invokeConnection(request.method, request.payload, context);
		if (connection.handled) return connection.value;
		return agentHost.invokeRemote(remoteRequestFromHarnessRequest(request));
	}
}
