/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type BrowserWindow } from "electron";
import { wrapIpcHandler } from "./wrap";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { agentHost, bindRendererEventEmitter, ensureAgentHostLoaded } from "./agent/agentHostProxy";
import { slotManager } from "../agent/slotManager";
import { defaultAgentWorkspaceDir } from "../../../platform/agent/node/agent/agentPaths";
import { candidateRoots, cliAuth, cliCancel, cliSkillsDir, cliStatus, cliUnauth, defaultRoot, listRoots, loadCatalog, readImageData as readConnectorImage, readMcpConfig } from "../../../platform/agent/node/extensions/mcp/connectors";
import { addSkill, expertDefaultRoot, expertListRoots, linkExpertAgents, listExpertCatalog, listSkillCatalog, mcpAuthStatus, mcpConfigPath, mcpConfigRead, mcpConfigSave, mcpDelete, mcpList, mcpToggle, mcpUpsert, readExpertAgent, readImageData as readNinsorResourceImage, readSkillCatalogSkill, removeSkill, toggleSkill } from "../../../platform/agent/node/extensions/extensionResources";
import { confirmWorkBuddyImport, getWorkBuddyImportStatus, previewWorkBuddyImport, rollbackWorkBuddyImport } from "../../../platform/agent/node/extensions/mcp/partnerImport";

import {
	absolutePath,
	assertPolicyModelAllowed,
	assertPolicySkillUploadAllowed,
	emailComposePayload,
	emailMutationPayload,
	emailRuleSchedule,
	emailSearchPayload,
	emailTagMutationPayload,
	enumValue,
	fromNinsorPermissionMode,
	httpUrl,
	memoryScope,
	modelId,
	normalizePromptContent,
	numberValue,
	openDialogOptions,
	optionalCwd,
	optionalFiniteInteger,
	optionalFiniteNumber,
	optionalNonNegativeIntegerArray,
	optionalString,
	optionalStringArray,
	permissionRules,
	providerId,
	publicPermissionMode,
	recordValue,
	requiredBoolean,
	requiredString,
	requiredStringArray,
	saveDialogOptions,
	stringValue,
	throwWorkspaceIpcError,
	toNinsorPermissionMode,
	writeAllowedRoot,
	type RecordValue,
} from "./validation";

export function registerConnectorsIpc(getWindow: () => BrowserWindow | null): void {
	const ensureAgentHost = async () => { await ensureAgentHostLoaded(); };

	const resolvePassiveCwd = (): string => {
		const slotCwd = slotManager.getActiveCwd();
		if (typeof slotCwd === "string" && slotCwd.trim()) return slotCwd;
		if (slotManager.hasBuiltinActive()) {
			try {
				const hostCwd = agentHost.getCwd();
				if (typeof hostCwd === "string" && hostCwd.trim()) return hostCwd;
			} catch {
				// Fallback to default workspace dir when host is still starting
			}
		}
		return defaultAgentWorkspaceDir();
	};

	const assertConnectorRoot = (candidate: unknown): string => {
		const root = resolve(absolutePath(candidate, "root"));
		const allowed = candidateRoots(resolvePassiveCwd()).map((candidateRoot) => resolve(candidateRoot));
		const contained = allowed.some((candidateRoot) => root === candidateRoot || root.startsWith(candidateRoot + sep));
		if (!contained) throw new Error("connector root is outside allowed connector directories");
		return root;
	};
	const currentWindow = () => getWindow();
	const emitConnectorEvent = (channel: string, payload: unknown) => {
		const win = currentWindow();
		if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
	};
		wrapIpcHandler("skills:list", async (_e, args?: { cwd?: string | null }) => {
			await ensureAgentHost();
			return agentHost.listSkills(args?.cwd);
		});
		wrapIpcHandler("skills:add", async (_e, args: { path: string; cwd?: string | null }) => {
			const input = recordValue(args, "skill add payload");
			await assertPolicySkillUploadAllowed();
			return addSkill(requiredString(input.path, "skill path"), input.cwd === null || input.cwd === undefined ? undefined : absolutePath(input.cwd, "cwd"));
		});
		wrapIpcHandler("skills:remove", async (_e, args: { path: string; cwd?: string | null }) => {
			const input = recordValue(args, "skill remove payload");
			return removeSkill(requiredString(input.path, "skill path"), input.cwd === null || input.cwd === undefined ? undefined : absolutePath(input.cwd, "cwd"));
		});
		wrapIpcHandler("skills:toggle", async (_e, args: { name: string; enabled: boolean }) => {
			const input = recordValue(args, "skill toggle payload");
			return toggleSkill(requiredString(input.name, "skill name"), requiredBoolean(input.enabled, "enabled"));
		});
		wrapIpcHandler("mcp:list", async () => {
			const cwd = resolvePassiveCwd();
			const configured = await mcpList(cwd);
			if (!slotManager.hasBuiltinActive()) return configured;
			await ensureAgentHost();
			const live = new Map(agentHost.mcpStatus().map((entry) => [entry.serverName, entry]));
			return configured.map((entry) => {
				const current = live.get(String(entry.name));
				return current ? { ...entry, runtimeStatus: current.status, toolCount: current.toolCount, ...(current.emailProfile ? { emailProfile: current.emailProfile } : {}), ...(current.error ? { runtimeError: current.error } : {}) } : entry;
			});
		});
		wrapIpcHandler("mcp:status", async () => {
			if (!slotManager.hasBuiltinActive()) return [];
			await ensureAgentHost();
			return agentHost.mcpStatus();
		});
		wrapIpcHandler("mcp:upsert", async (_e, args: { server: { name?: string; [key: string]: unknown } }) => {
			const input = recordValue(args, "MCP upsert payload");
			const server = recordValue(input.server, "MCP server");
			const name = typeof server.name === "string" && server.name.trim() ? server.name : "server";
			if (!/^[a-zA-Z0-9._-]{1,64}$/.test(name)) throw new Error("MCP server name must be 1-64 chars of [a-zA-Z0-9._-]");
			await mcpUpsert(name, server, resolvePassiveCwd());
			if (slotManager.hasBuiltinActive()) {
				await ensureAgentHost();
				await agentHost.reloadMcp();
			}
		});
		wrapIpcHandler("mcp:delete", async (_e, args: { name: string }) => {
			await mcpDelete(requiredString(recordValue(args, "MCP delete payload").name, "MCP server name"), resolvePassiveCwd());
			if (slotManager.hasBuiltinActive()) {
				await ensureAgentHost();
				await agentHost.reloadMcp();
			}
		});
		wrapIpcHandler("mcp:toggle", async (_e, args: { name: string; enabled: boolean }) => {
			const input = recordValue(args, "MCP toggle payload");
			await mcpToggle(requiredString(input.name, "MCP server name"), requiredBoolean(input.enabled, "enabled"), resolvePassiveCwd());
			if (slotManager.hasBuiltinActive()) {
				await ensureAgentHost();
				await agentHost.reloadMcp();
			}
		});
		wrapIpcHandler("mcp:config-path", async () => mcpConfigPath());
		wrapIpcHandler("mcp:config-read", async () => {
			return { filePath: await mcpConfigPath(), content: JSON.stringify(await mcpConfigRead(resolvePassiveCwd()), null, 2) };
		});
		wrapIpcHandler("mcp:config-save", async (_e, args: { content: string }) => {
			const input = recordValue(args, "MCP config-save payload");
			await mcpConfigSave(requiredString(input.content, "content"), resolvePassiveCwd());
			if (slotManager.hasBuiltinActive()) {
				await ensureAgentHost();
				await agentHost.reloadMcp();
			}
		});
		wrapIpcHandler("mcp_auth_trigger", async (_e, args: unknown) => {
			await ensureAgentHost();
			const serverName = requiredString(recordValue(args, "MCP auth payload").serverName, "serverName");
			const result = await agentHost.authorizeMcp(serverName);
			return result.status === "authorized" ? result : { ...result, status: result.status };
		});
		wrapIpcHandler("mcp_auth_cancel", async (_e, args: unknown) => {
			await ensureAgentHost();
			return { cancelled: agentHost.cancelMcpAuthorization(requiredString(recordValue(args, "MCP auth cancel payload").serverName, "serverName")) };
		});
		wrapIpcHandler("mcp_auth_status", async () => {
			return mcpAuthStatus(resolvePassiveCwd());
		});
		wrapIpcHandler("skills_catalog_default_root", async () => {
			return join(resolvePassiveCwd(), ".pi", "skills");
		});
		wrapIpcHandler("skills_catalog_list_roots", async (_e, args: unknown) => {
			const input = recordValue(args, "skills catalog roots payload");
			return [absolutePath(input.root, "root")];
		});
		wrapIpcHandler("skills_catalog_load", async (_e, args?: unknown) => {
			const input = args === undefined || args === null ? {} : recordValue(args, "skills catalog load payload");
			const root = input.root === undefined || input.root === null ? join(resolvePassiveCwd(), ".pi", "skills") : absolutePath(input.root, "root");
			const builtinRoot = input.builtinRoot === undefined || input.builtinRoot === null || input.builtinRoot === "" ? "" : absolutePath(input.builtinRoot, "builtinRoot");
			return listSkillCatalog(root, builtinRoot);
		});
		wrapIpcHandler("skills_catalog_read_skill", async (_e, args: unknown) => {
			const input = recordValue(args, "skills catalog read payload");
			const dir = absolutePath(input.dir, "dir");
			const cwd = resolvePassiveCwd();
			const root = input.root === undefined || input.root === null ? join(cwd, ".pi", "skills") : absolutePath(input.root, "root");
			const builtinRoot = input.builtinRoot === undefined || input.builtinRoot === null || input.builtinRoot === "" ? "" : absolutePath(input.builtinRoot, "builtinRoot");
			const roots = [root, builtinRoot, join(cwd, ".pi", "skills")].filter(Boolean);
			return readSkillCatalogSkill(dir, [...new Set(roots)]);
		});
	wrapIpcHandler("connectors_default_root", async () => defaultRoot(resolvePassiveCwd()));
		wrapIpcHandler("connectors_list_roots", async (_e, args: unknown) => listRoots(absolutePath(recordValue(args, "connector roots payload").root, "root")));
		wrapIpcHandler("connectors_load", async (_e, args?: unknown) => {
			const input = args === undefined || args === null ? {} : recordValue(args, "connector load payload");
			return loadCatalog(resolvePassiveCwd(), input.root === undefined || input.root === null ? undefined : absolutePath(input.root, "root"));
		});
		wrapIpcHandler("connectors_icon", async (_e, args: unknown) => {
			const input = recordValue(args, "connector icon payload");
			const root = input.root === undefined || input.root === null ? await defaultRoot(resolvePassiveCwd()) : absolutePath(input.root, "root");
			if (!root) throw new Error("connector asset root is unavailable");
			return readConnectorImage(absolutePath(input.path, "path"), root);
		});
		wrapIpcHandler("connectors_read_mcp_config", async (_e, args: unknown) => { const input = recordValue(args, "connector mcp payload"); return readMcpConfig(absolutePath(input.root, "root"), requiredString(input.source, "source")); });
		wrapIpcHandler("connectors_cli_status", async (_e, args: unknown) => { const input = recordValue(args, "connector status payload"); return cliStatus(assertConnectorRoot(input.root), requiredString(input.source, "source")); });
		wrapIpcHandler("connectors_cli_auth", async (_e, args: unknown) => { const input = recordValue(args, "connector auth payload"); return cliAuth(assertConnectorRoot(input.root), requiredString(input.source, "source"), emitConnectorEvent); });
		wrapIpcHandler("connectors_cli_auth_cancel", async (_e, args: unknown) => cliCancel(requiredString(recordValue(args, "connector auth cancel payload").source, "source")));
		wrapIpcHandler("connectors_cli_unauth", async (_e, args: unknown) => { const input = recordValue(args, "connector unauth payload"); return cliUnauth(assertConnectorRoot(input.root), requiredString(input.source, "source")); });
		wrapIpcHandler("connectors_cli_skills_dir", async (_e, args: unknown) => { const input = recordValue(args, "connector skills payload"); return cliSkillsDir(absolutePath(input.root, "root"), requiredString(input.source, "source")); });
		wrapIpcHandler("experts_default_root", async () => {
			return expertDefaultRoot(resolvePassiveCwd());
		});
		wrapIpcHandler("experts_list_roots", async (_e, args: unknown) => expertListRoots(absolutePath(recordValue(args, "expert roots payload").root, "root")));
		wrapIpcHandler("experts_load", async (_e, args?: unknown) => {
			const input = args === undefined || args === null ? {} : recordValue(args, "expert load payload");
			const root = input.root === undefined || input.root === null || input.root === "" ? await expertDefaultRoot(resolvePassiveCwd()) : absolutePath(input.root, "root");
			return listExpertCatalog(root);
		});
		wrapIpcHandler("experts_thumbnail", async (_e, args: unknown) => {
			const input = recordValue(args, "expert thumbnail payload");
			const root = input.root === undefined || input.root === null ? await expertDefaultRoot(resolvePassiveCwd()) : absolutePath(input.root, "root");
			if (!root) throw new Error("expert asset root is unavailable");
			return readNinsorResourceImage(absolutePath(input.path, "path"), [root]);
		});
		wrapIpcHandler("experts_image_bytes", async (_e, args: unknown) => {
			const input = recordValue(args, "expert image payload");
			const root = input.root === undefined || input.root === null ? await expertDefaultRoot(resolvePassiveCwd()) : absolutePath(input.root, "root");
			if (!root) throw new Error("expert asset root is unavailable");
			return readNinsorResourceImage(absolutePath(input.path, "path"), [root]);
		});
		wrapIpcHandler("experts_read_agent_prompt", async (_e, args: unknown) => {
			const input = recordValue(args, "expert prompt payload");
			return readExpertAgent(absolutePath(input.root, "root"), requiredString(input.plugin, "plugin"), requiredString(input.agentName, "agentName"));
		});
		wrapIpcHandler("experts_link_agents", async (_e, args: unknown) => {
			const input = recordValue(args, "expert link payload");
			return linkExpertAgents(absolutePath(input.root, "root"), requiredString(input.plugin, "plugin"), optionalStringArray(input.agentNames, "agentNames"));
		});
		wrapIpcHandler("workbuddy_import_preview", async (_e, args: unknown) => {
			const input = recordValue(args, "WorkBuddy import preview payload");
			return previewWorkBuddyImport(absolutePath(input.sourceRoot, "sourceRoot"), requiredString(input.pluginId, "pluginId"));
		});
		wrapIpcHandler("workbuddy_import_confirm", async (_e, args: unknown) => {
			const input = recordValue(args, "WorkBuddy import confirm payload");
			return confirmWorkBuddyImport(requiredString(input.previewToken, "previewToken"));
		});
		wrapIpcHandler("workbuddy_import_status", async (_e, args: unknown) => {
			const input = recordValue(args, "WorkBuddy import status payload");
			return getWorkBuddyImportStatus(requiredString(input.importId, "importId"));
		});
		wrapIpcHandler("workbuddy_import_rollback", async (_e, args: unknown) => {
			const input = recordValue(args, "WorkBuddy import rollback payload");
			return rollbackWorkBuddyImport(requiredString(input.importId, "importId"));
		});
		wrapIpcHandler("marketplace_list", async (_e, opts?: { force?: boolean; maxPages?: number }) => {

			const safeOpts = opts && typeof opts === "object" ? opts : {};
			const maxPages = safeOpts.maxPages;
			const force = safeOpts.force === true;

			const { marketplaceScan } = await import("../../../platform/agent/node/resources/marketplace");
			return marketplaceScan({
				...(force ? { force: true } : {}),
				...(typeof maxPages === "number" && Number.isInteger(maxPages) && maxPages > 0
					? { maxPages }
					: {}),
			});
		});
		wrapIpcHandler("marketplace_action", async (_e, args: unknown) => {
			await ensureAgentHost();
			const input = recordValue(args, "marketplace action payload");
			const action = recordValue(input.action, "action");
			const type = enumValue(action.type, "action.type", ["install", "update", "uninstall", "refresh", "add_source", "remove_source", "add-source", "remove-source"] as const);
			const normalizedType = type === "add-source" ? "add_source" : type === "remove-source" ? "remove_source" : type;
			const normalized: Record<string, unknown> = { ...action, type: normalizedType };
			if (action.path !== undefined) normalized.path = absolutePath(action.path, "action.path");
			if (action.sourcePath !== undefined) normalized.sourcePath = absolutePath(action.sourcePath, "sourcePath");
			if (action.sourceUrlOrPath !== undefined && action.sourceUrlOrPath !== null) normalized.sourceUrlOrPath = requiredString(action.sourceUrlOrPath, "sourceUrlOrPath");
			if (action.url !== undefined) normalized.url = requiredString(action.url, "url");
			if (action.pluginRelativePath !== undefined) normalized.pluginRelativePath = requiredString(action.pluginRelativePath, "pluginRelativePath");

			const { marketplaceAction } = await import("../../../platform/agent/node/resources/marketplace");
			const result = await marketplaceAction(normalized);
			if (normalizedType === "install" || normalizedType === "update" || normalizedType === "uninstall") {
				// The package operation already succeeded on disk. A reload failure must not
				// be reported as an install failure; MCP server reload still runs below.
				try {
					await agentHost.reloadNinsorExtensions();
				} catch (error) {
					console.warn(`[marketplace] reloadNinsorExtensions after ${normalizedType} failed: ${error instanceof Error ? error.message : String(error)}`);
				}
				try {
					await agentHost.reloadMcp();
				} catch (error) {
					console.warn(`[marketplace] reloadMcp after ${normalizedType} failed: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
			return result;
		});
}
