/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
	stableDigest,
	NINIDE_COLLABORATION_PROTOCOL_VERSION,
	type BuddyAgentCard,
	type BuddyAgentRef,
	type BuddyCollaborationCommand,
	type BuddyCollaborationManifest,
	type BuddyExecutionRef,
	type BuddyIdentity,
	type BuddyRoom,
	type BuddyRoomMember,
	type BuddySideEffectIntent,
	type FederatedRoomGrant,
} from "@ninide/collaboration-protocol";
import type {
	ApprovalRequest,
	DelegationGrant,
	OrganizationMember,
	OrganizationRole,
	TaskControlProjection,
	TaskProjection,
} from "@ninide/collaboration-coordinator";
import type {
	NetworkSnapshot,
	NetworkTrustRootProjection,
	RelaySyncSchedulerSnapshot,
} from "@ninide/collaboration-network";
import type { BuddyInboxItem } from "@ninide/collaboration-inbox";
import type { RoomScope } from "@ninide/collaboration-room";

export type CollaborationTaskProjection = TaskProjection;

export interface CollaborationActivityProjection {
	id: string;
	kind: string;
	subject?: string;
	createdAt: string;
	taskId?: string;
	roomId?: string;
	executionRef?: BuddyExecutionRef;
}

export interface CollaborationUpdate {
	eventId: string;
	kind: string;
	taskId?: string;
	roomId?: string;
	updatedAt: string;
}

export interface CollaborationCapabilityProjection {
	id: string;
	providerId?: string;
	name: string;
	source: "pi-skill" | "pi-extension" | "prompt";
	visibility: "local" | "organization";
	status: "available" | "degraded";
	contract: {
		input: "context-refs";
		output: "artifact-or-message";
		approval: "before-external-commit";
	};
}

export interface McpCapabilityGovernanceProjection {
	serverName: string;
	toolName: string;
	providerId: string;
	roomId: string;
	dataScopes: string[];
	allowedActions: string[];
	approval: "before_external_commit";
	status: string;
}

export interface CollaborationSnapshot {
	protocol: "buddy/1.0";
	mode: "local-first";
	collaborationManifest?: BuddyCollaborationManifest;
	identity: BuddyIdentity;
	rooms: Array<{
		room: BuddyRoom;
		members: BuddyRoomMember[];
		memberCount: number;
		channelCount: number;
	}>;
	inbox: BuddyInboxItem[];
	tasks: CollaborationTaskProjection[];
	workflows: WorkflowSnapshot[];
	activity: CollaborationActivityProjection[];
	capabilities: {
		local: number;
		room: number;
		organization: number;
		directory: number;
	};
	capabilityCards: CollaborationCapabilityProjection[];
	mcpCapabilities: McpCapabilityGovernanceProjection[];
	policy: {
		dataScopes: string[];
		allowedActions: string[];
		forbiddenActions: string[];
		approval: "before_external_commit";
		expiresAt: string;
	};
	organization: {
		id: string;
		members: OrganizationMember[];
		delegations: DelegationGrant[];
		approvals: ApprovalRequest[];
		taskControls: TaskControlProjection[];
	};
	federatedRoomGrants: FederatedRoomGrantProjection[];
	network: NetworkSnapshot;
	relay: {
		status: "local" | "unknown" | "connecting" | "ready" | "degraded" | "closed";
		sync?: RelaySyncSchedulerSnapshot;
		pending: Array<{
			messageId: string;
			taskId: string;
			attempts: number;
			createdAt: string;
			lastAttemptAt?: string;
			lastError?: string;
		}>;
	};
	sideEffectIntents: SideEffectIntent[];
	updatedAt: string;
}

export interface SnapshotOptions {
	since?: number;
}

export interface SnapshotResponse {
	version: number;
	data: CollaborationSnapshot;
	hasMore: {
		events: boolean;
		inbox: boolean;
	};
}

export interface ProposeTaskInput {
	title: string;
	objective: string;
	capability?: string;
	roomId?: string;
	projectId?: string;
	contextRefs?: string[];
	capabilityInput?: Record<string, unknown>;
	sideEffectIntentId?: string;
	sideEffectFingerprint?: string;
	agentRef?: BuddyAgentRef;
}

export interface ProposeTaskResult {
	taskId: string;
	eventId: string;
	status: "proposed";
	roomId: string;
	executionRef: BuddyExecutionRef;
}

export interface CollaborationCommandResult extends ProposeTaskResult {
	mode: BuddyCollaborationCommand["mode"];
	projectId?: string;
	roomId: string;
	contract: {
		dataScopes: string[];
		artifactTypes: string[];
		approval: "before_external_commit";
		execution: "local" | "organization-provider" | "network-proposal";
	};
}

export interface CollaborationExecutionResult {
	taskId: string;
	status: "accepted" | "failed" | "rejected";
	executionRef?: BuddyExecutionRef;
	providerId?: string;
	verifierId?: string;
	bundleDigest?: string;
	artifactIds: string[];
	evidenceCount: number;
}

export type SideEffectIntent = BuddySideEffectIntent;

export interface WorkflowNodeInput {
	id: string;
	dependsOn?: string[];
	taskId?: string;
	title?: string;
	objective?: string;
	capability?: string;
	projectId?: string;
	roomId?: string;
	contextRefs?: string[];
	dataScopes?: string[];
	artifactTypes?: string[];
	capabilityInput?: Record<string, unknown>;
	agentRef?: BuddyAgentRef;
	crossNetwork?: boolean;
	sideEffectIntentId?: string;
	sideEffectFingerprint?: string;
}

export interface WorkflowProposalInput {
	title: string;
	mode: "personal" | "organization";
	projectId?: string;
	nodes: WorkflowNodeInput[];
}

export interface WorkflowNodeSnapshot {
	id: string;
	taskId: string;
	dependsOn: string[];
	title: string;
	status: "pending" | "running" | "accepted" | "rejected" | "failed" | "blocked";
	agentRef?: BuddyAgentRef;
	providerId?: string;
	capability?: string;
	projectId?: string;
	roomId?: string;
	dataScopes?: string[];
	sideEffectIntentId?: string;
	sideEffectFingerprint?: string;
	execution?: CollaborationExecutionResult;
	reason?: string;
}

export type WorkflowControlAction = "pause" | "resume" | "cancel" | "takeover" | "revision";

export interface WorkflowControlProjection {
	state: WorkflowControlAction;
	actorId: string;
	updatedAt: string;
	reason?: string;
}

export interface WorkflowSnapshot {
	workflowId: string;
	title: string;
	mode: "personal" | "organization";
	projectId?: string;
	status: "proposed" | "running" | "paused" | "cancelled" | "accepted" | "rejected" | "failed" | "blocked";
	nodes: WorkflowNodeSnapshot[];
	control?: WorkflowControlProjection;
	createdAt: string;
	updatedAt: string;
}

export interface WorkflowExecutionResult {
	workflowId: string;
	status: Exclude<WorkflowSnapshot["status"], "proposed" | "running">;
	nodes: Array<WorkflowNodeSnapshot & { execution?: CollaborationExecutionResult }>;
}

export interface LocalTaskContract {
	taskId: string;
	title: string;
	objective: string;
	capability: string;
	mode: "personal" | "organization";
	dataScopes: string[];
	artifactTypes: string[];
	createdAt: string;
	projectId?: string;
	roomId?: string;
	contextRefs: string[];
	capabilityInput?: Record<string, unknown>;
	agentRef?: BuddyAgentRef;
	sideEffectIntentId?: string;
	sideEffectFingerprint?: string;
	executionRef: BuddyExecutionRef;
}

export interface NetworkTaskContract {
	taskId: string;
	title: string;
	objective: string;
	capability: string;
	dataScopes: string[];
	artifactTypes: string[];
	createdAt: string;
	expiresAt: string;
	mode: "network";
	projectId?: string;
	roomId?: string;
	agentRef?: BuddyAgentRef;
	sideEffectIntentId?: string;
	sideEffectFingerprint?: string;
	executionRef: BuddyExecutionRef;
}

export type TaskContract = LocalTaskContract | NetworkTaskContract;

export interface SharedEmailThreadInput {
	accountId: string;
	threadId: string;
	channelId: string;
	subject?: string;
	message?: string;
}

export interface SharedEmailThreadResult {
	eventId: string;
	channelId: string;
	threadId: string;
}

export interface NetworkDeliveryResult {
	awardStatus: "awarded";
	status: "pending_delivery" | "delivered" | "failed";
	proposalId: string;
	bidId: string;
	providerId: string;
	reason?: string;
}

export interface AddOrganizationMemberInput {
	id: string;
	handle: string;
	displayName: string;
	ownerUserId: string;
	role?: OrganizationRole;
}

export interface GrantDelegationInput {
	granteeId: string;
	taskId?: string;
	roomId?: string;
	allowedCapabilities: string[];
	allowedDataScopes: string[];
	expiresAt: string;
}

export type FederatedGrantOperation = FederatedRoomGrant["allowedOperations"][number];

export interface FederatedRoomGrantProjection {
	grantId: string;
	projectId: string;
	communityId: string;
	organizationId?: string;
	roomId: string;
	taskId?: string;
	requesterOrganizationId?: string;
	providerOrganizationId?: string;
	allowedPrincipals: string[];
	allowedCapabilities: string[];
	allowedDataScopes: string[];
	allowedActions: string[];
	allowedOperations: FederatedGrantOperation[];
	issuedAt: string;
	expiresAt: string;
	revokedAt?: string;
	issuerId: string;
	status: "active" | "expired" | "revoked";
}

export interface IssueFederatedRoomGrantInput {
	projectId: string;
	roomId: string;
	principalId: string;
	providerOrganizationId?: string;
	taskId?: string;
	allowedCapabilities: string[];
	allowedDataScopes: string[];
	allowedActions: string[];
	allowedOperations: FederatedGrantOperation[];
	expiresAt: string;
}

export interface OrganizationRoomMemberInput {
	roomId: string;
	principalId: string;
	role?: "member" | "observer" | "agent";
}

export interface RegisterNetworkPeerInput {
	identity: BuddyIdentity;
	capabilities: import("@ninide/collaboration-protocol").BuddyCapability[];
	agentCard?: BuddyAgentCard;
}

export const LOCAL_SCOPE: RoomScope = {
	communityId: "local-community",
	organizationId: "local-organization",
	roomId: "personal-room",
};

export const LOCAL_IDENTITY: BuddyIdentity = {
	id: "buddy-local",
	handle: "me",
	displayName: "My Buddy",
	ownerUserId: "local-user",
	organizationId: LOCAL_SCOPE.organizationId,
	trustLevel: "local",
	status: "idle",
};

export function normalizeContextRefs(values: readonly string[] | undefined): string[] {
	return [...new Set((values ?? [])
		.map((value) => value.trim())
		.filter((value) => /^(?:project|room|asset|artifact|session):[A-Za-z0-9._:/-]+$/u.test(value)))]
		.slice(0, 32);
}

export function collaborationRoomId(projectId: string | undefined, mode: "personal" | "organization"): string {
	if (!projectId) return "personal-room";
	return `project-${stableDigest({ projectId, mode })}`;
}

export function taskRoomId(contract: Pick<LocalTaskContract, "projectId" | "mode" | "roomId">): string {
	return contract.roomId ?? collaborationRoomId(contract.projectId, contract.mode);
}

export function normalizeTaskDataScopes(values: readonly string[] | undefined, roomId: string): string[] {
	const scopes = [...new Set((values ?? [`room:${roomId}`]).map((value) => value.trim()).filter(Boolean))];
	if (scopes.some((scope) => scope.startsWith("room:") && scope !== `room:${roomId}` && scope !== "room:project-*")) {
		throw new Error("task data scope must match its collaboration room");
	}
	return scopes;
}

export function executionRefFor(taskId: string, providerId?: string): BuddyExecutionRef {
	return {
		executionId: `execution:${taskId}`,
		taskId,
		workflowId: `workflow:${taskId}`,
		stepId: `step:${taskId}:root`,
		teamId: `team:${taskId}`,
		...(providerId ? { memberId: providerId } : {}),
	};
}

export function normalizeAgentRef(value: BuddyAgentRef | undefined): BuddyAgentRef | undefined {
	if (!value) return undefined;
	const id = value.id.trim();
	if (!id || !/^[A-Za-z0-9._:@/-]{1,160}$/u.test(id)) throw new Error("agentRef id is invalid");
	return { type: value.type, id };
}

export function localRoom(scope: RoomScope, identity: BuddyIdentity, kind: BuddyRoom["kind"] = "personal", handle = "My Workspace"): BuddyRoom {
	return {
		id: scope.roomId,
		handle,
		kind,
		ownerUserId: identity.ownerUserId,
		organizationId: scope.organizationId,
		visibility: "private",
		channels: [
			{ id: "inbox", handle: "Inbox", kind: "channel" },
			{ id: "work", handle: "Work", kind: "channel" },
		],
		members: [{
			principalId: identity.id,
			role: "owner",
			joinedAt: new Date().toISOString(),
			active: true,
		}],
		policy: {
			visibility: kind === "team" ? "org" : "private",
			allowedTrustLevels: kind === "team" ? ["local", "org"] : ["local"],
			retention: "owner",
			allowExternalSideEffects: false,
		},
	};
}

export function buildCollaborationManifest(): BuddyCollaborationManifest {
	return {
		protocol: NINIDE_COLLABORATION_PROTOCOL_VERSION,
		pluginId: "ninide-collaboration",
		capabilities: [
			{ id: "identity", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization", "network"], transport: "ipc", redactedProjection: true },
			{ id: "rooms", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization", "network"], transport: "relay", redactedProjection: true },
			{ id: "tasks", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization", "network"], transport: "ipc", redactedProjection: true },
			{ id: "workflows", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization"], transport: "ipc", redactedProjection: true },
			{ id: "policy", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization", "network"], transport: "ipc", redactedProjection: true },
			{ id: "approval", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["organization", "network"], transport: "ipc", redactedProjection: true },
			{ id: "evidence", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization", "network"], transport: "ipc", redactedProjection: true },
			{ id: "verification", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization", "network"], transport: "ipc", redactedProjection: true },
			{ id: "side-effects", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["personal", "organization", "network"], transport: "ipc", redactedProjection: true },
			{ id: "directory", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["network"], transport: "relay", redactedProjection: true },
			{ id: "relay", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["network"], transport: "relay", redactedProjection: true },
			{ id: "a2a", version: NINIDE_COLLABORATION_PROTOCOL_VERSION, modes: ["network"], transport: "a2a", redactedProjection: true },
		],
		invariants: ["single-runtime-source-of-truth", "discovery-is-not-authorization", "provider-cannot-self-verify", "renderer-receives-redacted-projection"],
	};
}
