/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHost } from "./agent/agentHostProxy";
import {
	emailComposePayload,
	emailMutationPayload,
	emailSearchPayload,
	emailTagMutationPayload,
	enumValue,
	optionalFiniteInteger,
	optionalFiniteNumber,
	optionalNonNegativeIntegerArray,
	optionalStringArray,
	absolutePath,
	recordValue,
	requiredBoolean,
	requiredString,
	requiredStringArray,
	stringValue,
	type RecordValue,
} from "./validation";

export async function dispatchCapabilitySnapshot(payload: RecordValue): Promise<unknown> {
	const sessionId = payload.sessionId === undefined ? agentHost.getSession()?.sessionId : requiredString(payload.sessionId, "sessionId");
	const context = agentHost.getContext();
	const permission = (await import("../../../platform/agent/node/permissions/agentPermissionBridge")).agentPermissionBridge;
	const [catalog, rules, mode, plugins, pluginInventory, resources, mcp, commands] = await Promise.all([
		agentHost.providerCatalog(),
		permission.readRules(),
		permission.readMode(),
		agentHost.listPlugins(),
		agentHost.pluginInventory(),
		agentHost.resourceInventory(),
		Promise.resolve(agentHost.mcpStatus()),
		Promise.resolve(agentHost.listCommands()),
	]);
	const readiness = agentHost.pluginReadiness();
	return {
		runtime: "pi",
		providerIds: catalog.providers.map((provider: { id: string }) => provider.id),
		modelIds: catalog.models.map((model: { providerId: string; modelId: string }) => `${model.providerId}/${model.modelId}`),
		permission: { mode, ruleCount: rules.length },
		plan: null,
		planOwner: "pi-plan-mode",
		tasks: { sessionId, source: "pi-native", note: "todo list is owned by pi's @juicesharp/rpiv-todo when installed; otherwise the bundled pi todo tool." },
		mcp: mcp.map((entry: { serverName?: string; status?: string; toolCount?: number }) => ({ serverName: entry.serverName, status: entry.status, toolCount: entry.toolCount })),
		plugins: plugins.map((entry: { id?: string; enabled?: boolean; status?: string }) => ({ id: entry.id, enabled: entry.enabled, status: entry.status })),
		resources: { extensions: (pluginInventory as any)?.ninsorAgentExtensions?.length, skills: resources.skills?.length ?? 0, prompts: resources.prompts?.length ?? 0, themes: resources.themes?.length ?? 0, diagnostics: Object.keys(resources.diagnostics ?? {}).length },
		commands: Array.isArray(commands) ? commands.length : 0,
		contextReady: Boolean(context),
		pluginReadiness: readiness,
	};
}

export async function dispatchCapabilityEmail(payload: RecordValue, source: "renderer" | "harness"): Promise<unknown> {
	const harness = source === "harness";
	const requireHarnessConfirmation = (confirmed: boolean | undefined, operation: string) => {
		if (harness && confirmed !== true) throw Object.assign(new Error(`${operation} requires confirmation`), { code: "confirmation_required" });
	};
	const action = enumValue(payload.action, "action", ["provider-diagnostics", "accounts", "rules", "save-rule", "delete-rule", "run-rule", "run-scheduled-rules", "sync", "sync-states", "triage", "prepare-processing-plan", "confirm-processing-plan", "execute-processing-plan", "cancel-processing-plan", "processing-plans", "threads", "threads-page", "reply-zero", "action-center-query", "contact-projection", "ack-inbox", "digest", "thread", "drafts", "scheduled-sends", "pending-sends", "prepare-schedule-send", "schedule-send", "cancel-scheduled-send", "cancel-pending-send", "labels", "workspace-tags", "update-workspace-tags", "update", "unsubscribe", "sender-policy", "share-thread", "create-reminder", "move-to-project", "attachments", "attachment-download", "create-draft", "prepare-send", "queue-send", "send-draft", "audit", "analyses", "save-analysis", "review-analysis", "link-analysis", "create-reminders-from-analysis", "registry-list", "registry-readiness", "registry-set-enabled", "registry-reauthorize", "registry-register", "registry-remove", "registry-diagnostics"] as const);
	const { emailHandlers } = await import("@app/capabilityEmail");
	if (action === "provider-diagnostics") return emailHandlers.providerDiagnostics();
	if (action === "accounts") return emailHandlers.accounts();
	if (action === "rules") return emailHandlers.rules();
	if (action === "delete-rule") return emailHandlers.deleteRule(requiredString(payload.ruleId, "ruleId"));
	if (action === "run-rule") return emailHandlers.runRule(requiredString(payload.ruleId, "ruleId"));
	if (action === "run-scheduled-rules") return emailHandlers.runScheduledRules();
	if (action === "save-rule") {
		const name = requiredString(payload.name, "name");
		if (!Array.isArray(payload.actions) || payload.actions.length === 0 || payload.actions.length > 5) throw new Error("actions must contain 1 to 5 items");
		return emailHandlers.saveRule({ id: payload.ruleId === undefined ? undefined : requiredString(payload.ruleId, "ruleId"), name, enabled: payload.enabled === undefined ? true : requiredBoolean(payload.enabled, "enabled"), condition: payload.condition as never, actions: payload.actions as never, schedule: payload.schedule === null ? null : payload.schedule as never });
	}
	if (action === "sync") return emailHandlers.sync({ accountId: requiredString(payload.accountId, "accountId"), ...(payload.cursor === undefined ? {} : { cursor: requiredString(payload.cursor, "cursor") }), ...(payload.limit === undefined ? {} : { limit: optionalFiniteInteger(payload.limit, "limit", 100, 1, 500) }), ...(payload.full === undefined ? {} : { full: requiredBoolean(payload.full, "full") }) });
	if (action === "sync-states") return emailHandlers.syncStates(payload.accountId === undefined ? undefined : requiredString(payload.accountId, "accountId"));
	if (action === "triage") return emailHandlers.triage(emailSearchPayload(payload) as never);
	if (action === "action-center-query") return emailHandlers.actionCenterQuery(payload as never);
	if (action === "contact-projection") return emailHandlers.projectContacts(payload as never);
	if (action === "prepare-processing-plan") return emailHandlers.prepareProcessingPlan(payload as never);
	if (action === "confirm-processing-plan") return emailHandlers.confirmProcessingPlan(requiredString(payload.planId, "planId"), harness);
	if (action === "execute-processing-plan") { if (harness && payload.confirmationToken === undefined) requireHarnessConfirmation(undefined, "Email processing plan"); return emailHandlers.executeProcessingPlan(requiredString(payload.planId, "planId"), requiredString(payload.confirmationToken, "confirmationToken")); }
	if (action === "cancel-processing-plan") return emailHandlers.cancelProcessingPlan(requiredString(payload.planId, "planId"));
	if (action === "processing-plans") return emailHandlers.processingPlans();
	if (action === "threads") return emailHandlers.threads(emailSearchPayload(payload) as never);
	if (action === "threads-page") return emailHandlers.threadsPage(emailSearchPayload(payload) as never);
	if (action === "reply-zero") return emailHandlers.replyZero(emailSearchPayload(payload) as never);
	if (action === "ack-inbox") return emailHandlers.acknowledgeInbox(requiredString(payload.accountId, "accountId"), requiredString(payload.threadId, "threadId"), payload.messageDate === undefined ? undefined : requiredString(payload.messageDate, "messageDate"));
	if (action === "digest") return emailHandlers.digest(emailSearchPayload(payload) as never);
	if (action === "thread") return emailHandlers.thread(requiredString(payload.accountId, "accountId"), requiredString(payload.threadId, "threadId"));
	if (action === "drafts") return emailHandlers.drafts(payload.accountId === undefined ? undefined : requiredString(payload.accountId, "accountId"));
	if (action === "scheduled-sends") return emailHandlers.scheduledSends();
	if (action === "pending-sends") return emailHandlers.pendingSends();
	if (action === "prepare-schedule-send") return emailHandlers.prepareScheduleSend(requiredString(payload.draftId, "draftId"), requiredString(payload.scheduledAt, "scheduledAt"), harness);
	if (action === "schedule-send") { if (harness && payload.confirmationToken === undefined) requireHarnessConfirmation(undefined, "Scheduled send"); return emailHandlers.scheduleSend(requiredString(payload.draftId, "draftId"), requiredString(payload.scheduledAt, "scheduledAt"), payload.confirmationToken === undefined ? undefined : requiredString(payload.confirmationToken, "confirmationToken")); }
	if (action === "cancel-scheduled-send") return emailHandlers.cancelScheduledSend(requiredString(payload.scheduleId, "scheduleId"));
	if (action === "cancel-pending-send") return emailHandlers.cancelPendingSend(requiredString(payload.pendingId, "pendingId"));
	if (action === "labels") return emailHandlers.labels(requiredString(payload.accountId, "accountId"));
	if (action === "workspace-tags") return emailHandlers.workspaceTags();
	if (action === "update-workspace-tags") return emailHandlers.updateWorkspaceTags(emailTagMutationPayload(payload) as never);
	if (action === "update") { const input = emailMutationPayload(payload); const confirmed = input.confirmed === undefined ? undefined : requiredBoolean(input.confirmed, "confirmed"); const destructive = input.kind === "trash" || input.kind === "spam"; if (destructive) requireHarnessConfirmation(confirmed, "Email action"); return emailHandlers.update(input as never, harness && destructive && confirmed === true); }
	if (action === "unsubscribe") { const confirmed = payload.confirmed === undefined ? undefined : requiredBoolean(payload.confirmed, "confirmed"); requireHarnessConfirmation(confirmed, "Unsubscribe from mailing list"); return emailHandlers.unsubscribe({ accountId: requiredString(payload.accountId, "accountId"), messageId: requiredString(payload.messageId, "messageId"), ...(payload.threadId === undefined ? {} : { threadId: requiredString(payload.threadId, "threadId") }), ...(confirmed === undefined ? {} : { confirmed }) }, harness && confirmed === true); }
	if (action === "sender-policy") { const confirmed = payload.confirmed === undefined ? undefined : requiredBoolean(payload.confirmed, "confirmed"); const destructive = payload.policy === "block"; if (destructive) requireHarnessConfirmation(confirmed, "Sender policy"); return emailHandlers.setSenderPolicy({ senderEmail: requiredString(payload.senderEmail, "senderEmail"), policy: enumValue(payload.policy, "policy", ["signal", "noise", "block"] as const), ...(payload.accountId === undefined ? {} : { accountId: requiredString(payload.accountId, "accountId") }), ...(payload.threadId === undefined ? {} : { threadId: requiredString(payload.threadId, "threadId") }), ...(confirmed === undefined ? {} : { confirmed }) } as never, harness && destructive && confirmed === true); }
	if (action === "share-thread") return emailHandlers.shareThread({ accountId: requiredString(payload.accountId, "accountId"), threadId: requiredString(payload.threadId, "threadId"), channelId: requiredString(payload.channelId, "channelId"), ...(payload.message === undefined ? {} : { message: stringValue(payload.message, "message") }) });
	if (action === "create-reminder") return emailHandlers.createReminder({ accountId: requiredString(payload.accountId, "accountId"), threadId: requiredString(payload.threadId, "threadId"), description: requiredString(payload.description, "description"), remindAt: requiredString(payload.remindAt, "remindAt") });
	if (action === "move-to-project") return emailHandlers.moveToProject({ accountId: requiredString(payload.accountId, "accountId"), threadId: requiredString(payload.threadId, "threadId"), ...(payload.projectId === undefined ? {} : { projectId: requiredString(payload.projectId, "projectId") }) });
	if (action === "attachments") return emailHandlers.listAttachments(requiredString(payload.accountId, "accountId"), requiredString(payload.messageId, "messageId"));
	if (action === "attachment-download") return emailHandlers.downloadAttachment(requiredString(payload.accountId, "accountId"), requiredString(payload.attachmentId, "attachmentId"), requiredString(payload.messageId, "messageId"), absolutePath(payload.destinationDir, "destinationDir"));
	if (action === "create-draft") return emailHandlers.createDraft(emailComposePayload(payload) as never);
	if (action === "prepare-send") return emailHandlers.prepareSend(requiredString(payload.draftId, "draftId"), harness);
	if (action === "queue-send") return emailHandlers.queueSend(requiredString(payload.draftId, "draftId"), requiredString(payload.confirmationToken, "confirmationToken"), payload.undoWindowMs === undefined ? undefined : optionalFiniteInteger(payload.undoWindowMs, "undoWindowMs", 5000, 1000, 30000));
	if (action === "send-draft") return emailHandlers.sendDraft(requiredString(payload.draftId, "draftId"), payload.confirmationToken === undefined ? undefined : requiredString(payload.confirmationToken, "confirmationToken"));
	if (action === "analyses") return emailHandlers.listAnalyses({ ...(payload.accountId === undefined ? {} : { accountId: requiredString(payload.accountId, "accountId") }), ...(payload.threadId === undefined ? {} : { threadId: requiredString(payload.threadId, "threadId") }) });
	if (action === "save-analysis") return emailHandlers.saveAnalysis({ accountId: requiredString(payload.accountId, "accountId"), threadId: requiredString(payload.threadId, "threadId"), kind: enumValue(payload.kind, "kind", ["summary", "actions", "risk", "reply", "meeting"] as const), confidence: optionalFiniteNumber(payload.confidence, "confidence", 0, 0, 1), ...(payload.summary === undefined ? {} : { summary: requiredString(payload.summary, "summary") }), ...(payload.facts === undefined ? {} : { facts: payload.facts as never }), ...(payload.actions === undefined ? {} : { actions: payload.actions as never }), ...(payload.risks === undefined ? {} : { risks: payload.risks as never }), ...(payload.replyDraft === undefined ? {} : { replyDraft: payload.replyDraft as never }), ...(payload.meetingProposal === undefined ? {} : { meetingProposal: payload.meetingProposal as never }), ...(payload.linkedTaskIds === undefined ? {} : { linkedTaskIds: optionalStringArray(payload.linkedTaskIds, "linkedTaskIds") }), ...(payload.linkedProjectTaskIds === undefined ? {} : { linkedProjectTaskIds: optionalStringArray(payload.linkedProjectTaskIds, "linkedProjectTaskIds") }), ...(payload.linkedCalendarTaskId === undefined ? {} : { linkedCalendarTaskId: requiredString(payload.linkedCalendarTaskId, "linkedCalendarTaskId") }), ...(payload.linkedCalendarEventId === undefined ? {} : { linkedCalendarEventId: requiredString(payload.linkedCalendarEventId, "linkedCalendarEventId") }) } as never);
	if (action === "review-analysis") return emailHandlers.reviewAnalysis({ id: requiredString(payload.id, "id"), review: enumValue(payload.review, "review", ["accepted", "dismissed", "pending"] as const), ...(payload.reviewNote === undefined ? {} : { reviewNote: stringValue(payload.reviewNote, "reviewNote") }) });
	if (action === "link-analysis") return emailHandlers.linkAnalysis({ id: requiredString(payload.id, "id"), ...(payload.linkedDraftId === undefined ? {} : { linkedDraftId: requiredString(payload.linkedDraftId, "linkedDraftId") }), ...(payload.linkedReminderId === undefined ? {} : { linkedReminderId: requiredString(payload.linkedReminderId, "linkedReminderId") }), ...(payload.linkedTaskControlId === undefined ? {} : { linkedTaskControlId: requiredString(payload.linkedTaskControlId, "linkedTaskControlId") }), ...(payload.linkedTaskIds === undefined ? {} : { linkedTaskIds: optionalStringArray(payload.linkedTaskIds, "linkedTaskIds") }), ...(payload.linkedProjectTaskIds === undefined ? {} : { linkedProjectTaskIds: optionalStringArray(payload.linkedProjectTaskIds, "linkedProjectTaskIds") }), ...(payload.linkedCalendarTaskId === undefined ? {} : { linkedCalendarTaskId: requiredString(payload.linkedCalendarTaskId, "linkedCalendarTaskId") }), ...(payload.linkedCalendarEventId === undefined ? {} : { linkedCalendarEventId: requiredString(payload.linkedCalendarEventId, "linkedCalendarEventId") }) });
	if (action === "create-reminders-from-analysis") { requireHarnessConfirmation(payload.confirmed === undefined ? undefined : requiredBoolean(payload.confirmed, "confirmed"), "Create follow-up reminder"); const actionIndexes = optionalNonNegativeIntegerArray(payload.actionIndexes, "actionIndexes"); return emailHandlers.createRemindersFromAnalysis({ analysisId: requiredString(payload.analysisId, "analysisId"), ...(actionIndexes === undefined ? {} : { actionIndexes }), confirmed: payload.confirmed === true }); }
	if (action === "registry-list") return emailHandlers.registryList();
	if (action === "registry-readiness") return emailHandlers.registryReadiness();
	if (action === "registry-set-enabled") return emailHandlers.registrySetEnabled(requiredString(payload.id, "id"), requiredBoolean(payload.enabled, "enabled"));
	if (action === "registry-reauthorize") return emailHandlers.registryReauthorize(requiredString(payload.id, "id"));
	if (action === "registry-register") return emailHandlers.registryRegister({ ...(payload.id === undefined ? {} : { id: requiredString(payload.id, "id") }), providerType: enumValue(payload.providerType, "providerType", ["mcp", "gmail-api", "graph-api", "jmap-api"] as const), displayName: requiredString(payload.displayName, "displayName"), ...(payload.credentialRef === undefined ? {} : { credentialRef: requiredString(payload.credentialRef, "credentialRef") }), ...(payload.mcpServerName === undefined ? {} : { mcpServerName: requiredString(payload.mcpServerName, "mcpServerName") }), ...(payload.scopes === undefined ? {} : { scopes: optionalStringArray(payload.scopes, "scopes") }), ...(payload.enabledCapabilities === undefined ? {} : { enabledCapabilities: optionalStringArray(payload.enabledCapabilities, "enabledCapabilities") }), ...(payload.enabled === undefined ? {} : { enabled: requiredBoolean(payload.enabled, "enabled") }) });
	if (action === "registry-remove") return emailHandlers.registryRemove(requiredString(payload.id, "id"));
	if (action === "registry-diagnostics") return emailHandlers.registryDiagnostics();
	return emailHandlers.audit();
}

export async function dispatchCapabilityCollaboration(payload: RecordValue): Promise<unknown> {
	const action = enumValue(payload.action, "action", ["snapshot", "propose-task", "ack-inbox"] as const);
	const { collaborationRuntime } = await import("../collaboration/collaborationRuntime");
	if (action === "snapshot") return collaborationRuntime.snapshot();
	if (action === "propose-task") return collaborationRuntime.proposeTask({
		title: requiredString(payload.title, "title"),
		objective: requiredString(payload.objective, "objective"),
		...(payload.capability === undefined ? {} : { capability: requiredString(payload.capability, "capability") }),
		...(payload.roomId === undefined ? {} : { roomId: requiredString(payload.roomId, "roomId") }),
		...(payload.agentRef === undefined ? {} : { agentRef: (() => { const agentRef = recordValue(payload.agentRef, "agentRef"); return { type: enumValue(agentRef.type, "agentRef.type", ["expert", "personal-buddy", "organization-buddy", "external-buddy"] as const), id: requiredString(agentRef.id, "agentRef.id") }; })() }),
	});
	return collaborationRuntime.ackInbox(requiredString(payload.eventId, "eventId"));
}

export async function dispatchCapabilityCollaborationAdmin(payload: RecordValue): Promise<unknown> {
	const action = enumValue(payload.action, "action", [
		"snapshot", "propose", "org-member", "org-member-remove", "room-add", "room-remove", "delegation-grant", "delegation-revoke",
		"approval-request", "approval-decide", "task-control", "workflow-propose", "workflow-status", "workflow-execute", "workflow-control",
		"network-peer", "network-trust", "network-trust-root-add", "network-trust-root-revoke", "network-offer", "network-proposal", "network-negotiate", "network-agreement-revoke", "network-bid", "network-award",
		"a2a-card", "a2a-submit", "a2a-get",
		"federated-grants", "federated-grant-issue", "federated-grant-revoke",
	] as const);
	const { collaborationRuntime } = await import("../collaboration/collaborationRuntime");
	if (action === "snapshot") return collaborationRuntime.snapshot();
	if (action === "propose") return collaborationRuntime.proposeCollaboration({ mode: enumValue(payload.mode, "mode", ["personal", "organization", "network"] as const), title: requiredString(payload.title, "title"), objective: requiredString(payload.objective, "objective"), capability: payload.capability === undefined ? undefined : requiredString(payload.capability, "capability"), projectId: payload.projectId === undefined ? undefined : requiredString(payload.projectId, "projectId") });
	if (action === "org-member") return collaborationRuntime.addOrganizationMember({ id: requiredString(payload.id, "id"), handle: requiredString(payload.handle, "handle"), displayName: requiredString(payload.displayName, "displayName"), ownerUserId: requiredString(payload.ownerUserId, "ownerUserId"), role: payload.role === undefined ? undefined : enumValue(payload.role, "role", ["owner", "admin", "member", "auditor"] as const) });
	if (action === "org-member-remove") return collaborationRuntime.removeOrganizationMember({ memberId: requiredString(payload.memberId, "memberId") });
	if (action === "room-add") return collaborationRuntime.addOrganizationRoomMember({ roomId: requiredString(payload.roomId, "roomId"), principalId: requiredString(payload.principalId, "principalId"), role: payload.role === undefined ? undefined : enumValue(payload.role, "role", ["member", "observer", "agent"] as const) });
	if (action === "room-remove") return collaborationRuntime.removeOrganizationRoomMember({ roomId: requiredString(payload.roomId, "roomId"), principalId: requiredString(payload.principalId, "principalId") });
	if (action === "delegation-grant") return collaborationRuntime.grantOrganizationDelegation({ granteeId: requiredString(payload.granteeId, "granteeId"), taskId: payload.taskId === undefined ? undefined : requiredString(payload.taskId, "taskId"), roomId: payload.roomId === undefined ? undefined : requiredString(payload.roomId, "roomId"), allowedCapabilities: requiredStringArray(payload.allowedCapabilities, "allowedCapabilities"), allowedDataScopes: requiredStringArray(payload.allowedDataScopes, "allowedDataScopes"), expiresAt: requiredString(payload.expiresAt, "expiresAt") });
	if (action === "delegation-revoke") return collaborationRuntime.revokeOrganizationDelegation(requiredString(payload.delegationId, "delegationId"));
	if (action === "approval-request") return collaborationRuntime.requestApproval({ taskId: requiredString(payload.taskId, "taskId"), actions: requiredStringArray(payload.actions, "actions"), reason: requiredString(payload.reason, "reason") });
	if (action === "approval-decide") return collaborationRuntime.decideApproval({ approvalId: requiredString(payload.approvalId, "approvalId"), approved: requiredBoolean(payload.approved, "approved"), reason: payload.reason === undefined ? undefined : requiredString(payload.reason, "reason") });
	if (action === "task-control") return collaborationRuntime.controlTask({ taskId: requiredString(payload.taskId, "taskId"), action: enumValue(payload.control, "control", ["pause", "resume", "revoke", "takeover", "revision"] as const), reason: payload.reason === undefined ? undefined : requiredString(payload.reason, "reason") });
	if (action === "workflow-propose") return collaborationRuntime.proposeWorkflow({ title: requiredString(payload.title, "title"), mode: enumValue(payload.mode, "mode", ["personal", "organization"] as const), nodes: Array.isArray(payload.nodes) ? payload.nodes as never : (() => { throw new Error("nodes must be an array"); })() });
	if (action === "workflow-status") return collaborationRuntime.workflowStatus(requiredString(payload.workflowId, "workflowId"));
	if (action === "workflow-execute") return collaborationRuntime.executeWorkflow(requiredString(payload.workflowId, "workflowId"));
	if (action === "workflow-control") return collaborationRuntime.controlWorkflow({ workflowId: requiredString(payload.workflowId, "workflowId"), action: enumValue(payload.control, "control", ["pause", "resume", "cancel", "takeover", "revision"] as const), reason: payload.reason === undefined ? undefined : requiredString(payload.reason, "reason") });
	if (action === "network-peer") return collaborationRuntime.registerNetworkPeer({ identity: recordValue(payload.identity, "identity") as never, capabilities: Array.isArray(payload.capabilities) ? payload.capabilities as never : [], agentCard: payload.agentCard as never });
	if (action === "network-trust") return collaborationRuntime.setNetworkPeerTrust(requiredString(payload.peerId, "peerId"), enumValue(payload.trust, "trust", ["pending", "known", "trusted", "blocked", "revoked"] as const));
	if (action === "network-trust-root-add") return collaborationRuntime.addAgentCardTrustRoot(requiredString(payload.publicKeyPem, "publicKeyPem"));
	if (action === "network-trust-root-revoke") return collaborationRuntime.revokeAgentCardTrustRoot(requiredString(payload.keyRef, "keyRef"));
	if (action === "network-offer") return collaborationRuntime.networkPublishOffer(payload as never);
	if (action === "network-proposal") return collaborationRuntime.networkProposeService({ capabilityId: requiredString(payload.capabilityId, "capabilityId"), objective: requiredString(payload.objective, "objective"), dataScopes: requiredStringArray(payload.dataScopes, "dataScopes"), ...(payload.allowedActions === undefined ? {} : { allowedActions: requiredStringArray(payload.allowedActions, "allowedActions") }), artifactTypes: requiredStringArray(payload.artifactTypes, "artifactTypes"), expiresAt: requiredString(payload.expiresAt, "expiresAt") });
	if (action === "network-negotiate") return collaborationRuntime.networkNegotiateCapability({ offerId: requiredString(payload.offerId, "offerId"), proposalId: requiredString(payload.proposalId, "proposalId"), providerId: requiredString(payload.providerId, "providerId") });
	if (action === "network-agreement-revoke") return collaborationRuntime.networkRevokeCapabilityAgreement(requiredString(payload.agreementId, "agreementId"), requiredString(payload.reason, "reason"));
	if (action === "network-bid") return collaborationRuntime.networkSubmitBid(payload as never);
	if (action === "network-award") return collaborationRuntime.networkAwardBid(requiredString(payload.bidId, "bidId"));
	if (action === "federated-grants") return collaborationRuntime.federatedRoomGrantSnapshot();
	if (action === "federated-grant-issue") return collaborationRuntime.issueFederatedRoomGrant({
		projectId: requiredString(payload.projectId, "projectId"),
		roomId: requiredString(payload.roomId, "roomId"),
		principalId: requiredString(payload.principalId, "principalId"),
		providerOrganizationId: payload.providerOrganizationId === undefined ? undefined : requiredString(payload.providerOrganizationId, "providerOrganizationId"),
		taskId: payload.taskId === undefined ? undefined : requiredString(payload.taskId, "taskId"),
		allowedCapabilities: requiredStringArray(payload.allowedCapabilities, "allowedCapabilities"),
		allowedDataScopes: requiredStringArray(payload.allowedDataScopes, "allowedDataScopes"),
		allowedActions: requiredStringArray(payload.allowedActions, "allowedActions"),
		allowedOperations: requiredStringArray(payload.allowedOperations, "allowedOperations").map((operation) => enumValue(operation, "allowedOperations", ["endpoint.register", "task.send", "events.query"] as const)),
		expiresAt: requiredString(payload.expiresAt, "expiresAt"),
	});
	if (action === "federated-grant-revoke") return collaborationRuntime.revokeFederatedRoomGrant(requiredString(payload.grantId, "grantId"));
	if (action === "a2a-card") { const { createA2ARuntimeFacade } = await import("../collaboration/agentToAgentRuntimeAdapter"); return createA2ARuntimeFacade(collaborationRuntime).getAgentCard(); }
	if (action === "a2a-get") { const { createA2ARuntimeFacade } = await import("../collaboration/agentToAgentRuntimeAdapter"); return createA2ARuntimeFacade(collaborationRuntime).getTask(requiredString(payload.taskId, "taskId")); }
	const { createA2ARuntimeFacade } = await import("../collaboration/agentToAgentRuntimeAdapter");
	return createA2ARuntimeFacade(collaborationRuntime).submitTask(payload as never);
}
