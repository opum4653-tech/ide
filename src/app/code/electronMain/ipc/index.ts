/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app, ipcMain, type BrowserWindow } from "electron";
import { join } from "node:path";
import { hashPluginContent } from "../../../platform/extensions/node/pluginHost/pluginSecurity";
import { ninsorAgentHome } from "../../../platform/agent/node/agent/agentPaths";
import { registerNinsorBridgeIpc } from "./agent/agentBridge";
import { registerPluginHashIpc } from "./agent/pluginHash";
import { registerAgentIpc } from "./agent/agent";
import {
	agentHost,
	agentHostReady,
	bindAgentHost,
	bindRendererEventEmitterFn,
	ensureAgentHostLoaded,
} from "./agent/agentHostProxy";
import { registerAgentPathsIpc } from "./agent/agentPaths";
import { registerAgentsIpc } from "./agent/agents";
import { slotManager } from "../agent/slotManager";
import { registerAgentSlotIpc } from "./agentSlot";
import { registerArtifactsIpc } from "./artifacts";
import { registerAuditIpc } from "./audit";
import { registerCasdoorIpc } from "./casdoor";
import { registerCheckpointsIpc } from "./checkpoints";
import { registerCollaborationIpc } from "./collaboration";
import { registerConnectorsIpc } from "./connectors";
import { registerCustomCommandsIpc } from "./customCommands";
import { registerOutputStylesIpc } from "./outputStyles";
import { registerSessionBackgroundIpc } from "./sessionBackground";
import { registerStatusLineIpc } from "./statusLine";
import { registerDataDirIpc } from "./dataDir";
import { registerDiagnosticsIpc } from "./diagnostics";
import { registerEmailIpc } from "./email";
import { registerRpcAndEventBridge } from "./eventBridge";
import { registerGitPanelIpc } from "./gitPanel";
import { registerHarnessIpc } from "./localServer";
import { registerIgnoreIpc } from "./ignore";
import { registerMemoryIpc } from "./memory";
import { registerMiscIpc } from "./misc";
import { registerNetworkIpc } from "./network";
import { registerRepoMapIpc } from "./repomap";
import { registerMediaLibraryIpc } from "./mediaLibrary";
import { registerStorageIpc } from "./storage";
import { registerTerminalPanelIpc } from "./terminalPanel";
import { registerWorktreesIpc } from "./worktrees";
import { bindChannelRouterWindow } from "./channelRouter";
import { bindWrapWindowGetter, wrapIpcHandler } from "./wrap";

export { agentHostReady, bindAgentHost, bindRendererEventEmitterFn, ensureAgentHostLoaded };
export { dispatchHarnessRpc, dispatchTypedRpc } from "./typedRpc";

const STALE_HANDLERS: readonly string[] = [
	"agent:new-session", "agent:prompt", "agent:steer", "agent:follow-up", "agent:abort", "agent:set-model", "agent:current-model",
	"agent:session-surface-acquire", "agent:session-surface-release", "agent:session-surface-list",
	"agent:plugin-list", "agent:plugin-inventory", "agent:plugin-snapshot", "agent:plugin-readiness", "agent:tools-list", "agent:deepseek-cordis-snapshot", "agent:deepseek-pi-describe", "agent:deepseek-cordis-invoke", "agent:plugin-events", "agent:event-log", "agent:event-log-replay", "agent:event-log-surface-attach", "agent:event-log-surface-detach",
	"agent:plugin-enable", "agent:plugin-reload", "agent:extensions-reload", "agent:plugin-config", "agent:presets-list", "agent:preset-current", "agent:preset-default-save", "agent:preset-select",
	"agent:profile-packages", "agent:profile-install", "agent:profile-install-default-pi", "agent:profile-remove",
	"agent:renderer-plugin-entries", "agent:renderer-plugin-boot", "agent:renderer-plugin-module", "agent:remote-contributions",
	"agent:auth-status", "agent:providers-list", "harness:address",
	"harness:session-cursors", "harness:session-cursors-set", "harness:resume-token", "harness:resume-token-set",
	"dsh:remote", "dsh:rpc", "dsh:remote-register", "dsh:remote-unregister",
	"agents_list", "agents_get", "agents_save", "agents_delete", "agents_template", "agents_defaults_get", "agents_defaults_save", "tasks_list", "task_kill",
	"agent:load-session", "agent:session-info", "agent:session-usage", "agent:session-metadata-clear",
	"agent:commands-list", "agent:resolve-permission", "agent:resolve-question", "prompt_history", "session_search", "session_fork", "rewind_points", "rewind_execute",
	"agent:resource-inventory",
	"collaboration:snapshot", "collaboration:a2a-agent-card", "collaboration:a2a-task-submit", "collaboration:a2a-task-get", "collaboration:propose-task", "collaboration:propose", "collaboration:execute", "collaboration:ack-inbox",
	"collaboration:workflow-propose", "collaboration:workflow-execute", "collaboration:workflow-status", "collaboration:workflow-control",
	"collaboration:federated-grants", "collaboration:federated-grant-issue", "collaboration:federated-grant-revoke", "collaboration:network-retry",
	"agent:providers-save-provider", "agent:providers-save-model", "agent:providers-delete-provider", "agent:providers-delete-model", "agent:providers-fetch-models",
	"internal_reload", "email:create-reminders-from-analysis",
	"email:provider-diagnostics", "email:accounts", "email:rules", "email:save-rule", "email:delete-rule", "email:run-rule", "email:threads", "email:threads-page", "email:reply-zero", "email:ack-inbox", "email:digest", "email:thread", "email:action-center-query", "email:contact-projection", "email:action-center-create-reminders", "email:project-threads", "email:drafts", "email:scheduled-sends", "email:pending-sends", "email:prepare-schedule-send", "email:schedule-send", "email:cancel-scheduled-send", "email:cancel-pending-send", "email:labels", "email:update", "email:sender-policy", "email:attachments", "email:attachment-download", "email:create-draft", "email:prepare-send", "email:queue-send", "email:send-draft", "email:audit", "email:analyses", "email:save-analysis", "email:review-analysis", "email:link-analysis",
	"sessions:rename", "sessions:delete",
	"skills:list", "skills:add", "skills:remove", "skills:toggle", "mcp:list", "mcp:status", "mcp:upsert", "mcp:delete", "mcp:toggle", "mcp:config-path", "mcp:config-read", "mcp:config-save", "mcp_auth_trigger", "mcp_auth_cancel", "mcp_auth_status",
	"connectors_default_root", "connectors_list_roots", "connectors_load", "connectors_icon", "connectors_read_mcp_config", "connectors_cli_status", "connectors_cli_auth", "connectors_cli_auth_cancel", "connectors_cli_unauth", "connectors_cli_skills_dir", "skills_catalog_default_root", "skills_catalog_list_roots", "skills_catalog_load", "skills_catalog_read_skill",
	"experts_default_root", "experts_list_roots", "experts_load", "experts_thumbnail", "experts_image_bytes", "experts_read_agent_prompt", "experts_link_agents", "pi_set_session_expert", "pi_clear_session_expert", "workbuddy_import_preview", "workbuddy_import_confirm", "workbuddy_import_status", "workbuddy_import_rollback",
	"permission_list", "permission_save", "permission:get-scope", "permission:set-scope", "agent:runtime-config-get", "agent:runtime-config-update",
	"policy:get", "policy:save", "notify-channels:list", "notify-channels:save", "notify:dispatch", "knowledge-sources:list", "knowledge-sources:save", "storage-sources:list", "storage-sources:save",
	"plugins_list", "plugins_action", "marketplace_list", "marketplace_action", "library:list", "library:read", "library:remove",
	"dialog:open", "dialog:save", "dialog:ask", "dialog:confirm", "dialog:message",
	"clipboard:read-text", "clipboard:write-text",
	"window:minimize", "window:toggle-maximize", "window:close", "window:is-maximized", "window:set-titlebar-overlay", "window:edit",
	"voice:start", "voice:stop",
	"debug:toggle-devtools", "debug:reload", "debug:force-reload", "debug:info",
	"shellfs:read-file-base64",
];

export async function registerIpc(getWindow: () => BrowserWindow | null): Promise<void> {
	bindChannelRouterWindow(getWindow);
	bindWrapWindowGetter(getWindow);
	for (const channel of STALE_HANDLERS) ipcMain.removeHandler(channel);
	registerRpcAndEventBridge(getWindow);

	wrapIpcHandler("collaboration:snapshot", async () => {
		const { collaborationRuntime } = await import("../collaboration/collaborationRuntime");
		const resources = slotManager.hasBuiltinActive()
			? await (async () => {
				await ensureAgentHostLoaded();
				return agentHost.resourceInventory();
			})()
			: { skills: [], extensions: [], prompts: [] };
		collaborationRuntime.setCapabilityCards([
			...resources.skills.map((entry: any) => ({
				id: `pi-skill:${entry.name}`,
				name: entry.name,
				source: "pi-skill" as const,
				visibility: "local" as const,
				status: "available" as const,
				contract: { input: "context-refs" as const, output: "artifact-or-message" as const, approval: "before-external-commit" as const },
			})),
			...(resources.extensions ?? []).map((entry: any) => ({
				id: `pi-extension:${entry.id}`,
				name: entry.name,
				source: "pi-extension" as const,
				visibility: entry.sourceScope === "project" ? "organization" as const : "local" as const,
				status: entry.health === "failed" ? "degraded" as const : "available" as const,
				contract: { input: "context-refs" as const, output: "artifact-or-message" as const, approval: "before-external-commit" as const },
			})),
			...(resources.prompts ?? []).map((entry: any) => ({
				id: `prompt:${entry.name}`,
				name: entry.name,
				source: "prompt" as const,
				visibility: "local" as const,
				status: "available" as const,
				contract: { input: "context-refs" as const, output: "artifact-or-message" as const, approval: "before-external-commit" as const },
			})),
		]);
		const snapshot = collaborationRuntime.snapshot();
		const data = snapshot.data;
		let emailInboxItems: typeof data.inbox = [];
		try {
			const { emailHandlers } = await import("@app/capabilityEmail");
			const replyZero = await emailHandlers.replyZero({ limit: 50 });
			const inboxReceipts = new Map((await emailHandlers.inboxReceipts()).map((receipt) => [`${receipt.accountId}:${receipt.threadId}`, receipt]));
			emailInboxItems = replyZero.needsReply.map((item) => ({
				id: `email-inbox:${item.accountId}:${item.threadId}`,
				kind: "message" as const,
				principalId: data.identity.id,
				communityId: "email",
				eventId: `email:${item.accountId}:${item.threadId}`,
				title: `Reply Needed: ${item.subject || "(No Subject)"}`,
				summary: `${item.sender.address} · ${item.reason}`,
				createdAt: item.date,
				read: (() => { const receipt = inboxReceipts.get(`${item.accountId}:${item.threadId}`); return Boolean(receipt && (!receipt.messageDate || Date.parse(item.date) <= Date.parse(receipt.messageDate))); })(),
				source: "email" as const,
				emailAccountId: item.accountId,
				emailThreadId: item.threadId,
			}));
		} catch { /* ignore unavailable email capability */ }
		return {
			...data,
			mcpCapabilities: slotManager.hasBuiltinActive()
				? agentHost.mcpCapabilityGovernance()
				: { mode: "none", allowed: [], denied: [] },
			inbox: [...data.inbox, ...emailInboxItems].sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
			capabilities: {
				local: resources.skills.length,
				room: 0,
				organization: (resources.extensions ?? []).filter((entry: any) => entry.sourceScope === "project").length,
				directory: (resources.prompts ?? []).length,
			},
		};
	});

	registerCasdoorIpc(getWindow);
	registerStorageIpc(getWindow);
	registerMediaLibraryIpc();
	registerEmailIpc(getWindow);
	registerCollaborationIpc(getWindow);
	registerHarnessIpc(getWindow);
	registerAgentSlotIpc(getWindow);
	registerAgentIpc(getWindow);
	registerAgentsIpc();
	registerConnectorsIpc(getWindow);
	registerMemoryIpc();
	const getActiveRoot = () => slotManager.getActiveCwd() ?? null;
	const getActiveCwdString = () => slotManager.getActiveCwd() ?? "";
	const resolveTrusted = async (cwd: string) => {
		const mod = await import("@app/folderTrust");
		if (!mod.getFolderTrustStore()) {
			mod.mountFolderTrust({ storagePath: join(ninsorAgentHome(), "folder-trust.json") });
		}
		return mod.folderTrustHandlers.isTrusted(cwd);
	};
	registerTerminalPanelIpc({ getWindow, getTrustedRoot: getActiveRoot, isTrustedCwd: resolveTrusted });
	registerArtifactsIpc();
	registerGitPanelIpc({ getTrustedRoot: getActiveRoot, isTrustedCwd: resolveTrusted });
	registerWorktreesIpc({ getTrustedRoot: getActiveRoot, isTrustedCwd: resolveTrusted });
	registerIgnoreIpc({ getTrustedRoot: getActiveRoot, isTrustedCwd: resolveTrusted });
	registerNetworkIpc();
	registerRepoMapIpc({ getTrustedRoot: getActiveRoot, isTrustedCwd: resolveTrusted });
	registerCheckpointsIpc({ getTrustedRoot: getActiveRoot, isTrustedCwd: resolveTrusted });
	registerCustomCommandsIpc();
	registerOutputStylesIpc();
	registerSessionBackgroundIpc();
	registerStatusLineIpc();
	registerMiscIpc(getWindow);
	registerAuditIpc(getWindow);
	registerDiagnosticsIpc(getWindow);
	registerDataDirIpc();
	registerAgentPathsIpc();
	registerNinsorBridgeIpc();

	await Promise.all([
		import("./voice").then(({ registerVoiceIpc }) => registerVoiceIpc(getWindow)),
		import("./voiceLive").then(({ registerVoiceLiveIpc }) => registerVoiceLiveIpc(getWindow)),
		import("./lsp").then(({ registerLspIpcChannel }) => {
			registerLspIpcChannel(getActiveCwdString);
		}),
		import("./mentionProviders").then(({ registerMentionIpcChannel }) => {
			registerMentionIpcChannel(getActiveCwdString);
		}),
		import("./handoff").then(({ registerHandoffIpcChannel }) => {
			registerHandoffIpcChannel(getActiveCwdString);
		}),
		Promise.all([
			import("./editorAi"),
			import("../../../platform/agent/node/providers/modelAdapter"),
			import("../../../platform/agent/node/brain/observability/sessionMetrics"),
		]).then(([{ registerEditorAiIpcChannel }, { createNinsorModelInvoker }, { recordSessionUsageSample }]) => {
			const scopedInvoker = createNinsorModelInvoker({
				getModelRuntime: () => (slotManager.hasBuiltinActive() ? agentHost.getModelRuntime() : null),
			});
			registerEditorAiIpcChannel(
				getActiveCwdString,
				() => (slotManager.hasBuiltinActive() ? agentHost.getSession()?.sessionId : undefined),
				(sessionId, filePath, options) => {
					if (!slotManager.hasBuiltinActive()) {
						return Promise.resolve({ ok: false, restored: false, deleted: false });
					}
					return agentHost.restoreSingleFile(sessionId, filePath, options);
				},
				async (req) => {
					if (!slotManager.hasBuiltinActive()) {
						const slotPromptRes = await slotManager.sendSlotPrompt({
							prompt: req.userPrompt,
							cwd: slotManager.getActiveCwd(),
							signal: req.signal,
						});
						if (!slotPromptRes.ok) {
							throw new Error(slotPromptRes.error ?? "No active agent provider for editor AI");
						}
						return slotPromptRes.text ?? "";
					}
					const started = Date.now();
					const hostWithScoped = agentHost as typeof agentHost & {
						completeScoped?: (r: {
							role?: string;
							systemPrompt: string;
							userPrompt: string;
							maxTokens?: number;
							temperature?: number;
							feature?: string;
						}) => Promise<string>;
					};
					if (typeof hostWithScoped.completeScoped === "function") {
						return hostWithScoped.completeScoped({
							systemPrompt: req.systemPrompt,
							userPrompt: req.userPrompt,
							role: "fast",
							feature: "editor-ai",
						});
					}
					const out = await scopedInvoker({
						systemPrompt: req.systemPrompt,
						userPrompt: req.userPrompt,
						role: "fast",
						signal: req.signal,
					});
					const sid = agentHost.getSession()?.sessionId;
					if (sid) {
						recordSessionUsageSample({
							sessionId: sid,
							category: "inline",
							latencyMs: Math.max(0, Date.now() - started),
						});
					}
					return out;
				},
			);
		}),
	]);

	void app.getVersion();
	registerPluginHashIpc(hashPluginContent);
}
