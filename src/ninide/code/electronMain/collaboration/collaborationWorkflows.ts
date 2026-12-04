/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
	createEvent,
	type BuddyCapability,
	type BuddyCollaborationCommand,
	type BuddyEvent,
	type BuddyEvidenceBundle,
	type BuddyExecutionRef,
	type BuddyIdentity,
	type BuddyTaskEnvelope,
	type CapabilityProvider,
} from "@ninide/collaboration-protocol";
import {
	createTaskProposal,
	OrganizationCoordinator,
	OrganizationTaskExecutor,
	OrganizationWorkflowExecutor,
	projectTasks,
	type OrganizationTaskExecutionInput,
	type OrganizationWorkflowNode,
	type TaskVerifier,
} from "@ninide/collaboration-coordinator";
import type { DurableRelayOutbox, NetworkMutation, OpenNetworkCoordinator, RelaySyncScheduler, ServiceProposal } from "@ninide/collaboration-network";
import type { InboxProjection } from "@ninide/collaboration-inbox";
import type { InMemoryRoomStore, RoomScope } from "@ninide/collaboration-room";
import { randomUUID } from "node:crypto";
import {
	buildCollaborationManifest,
	executionRefFor,
	normalizeAgentRef,
	normalizeContextRefs,
	normalizeTaskDataScopes,
	type CollaborationCapabilityProjection,
	type CollaborationCommandResult,
	type CollaborationExecutionResult,
	type CollaborationSnapshot,
	type FederatedRoomGrantProjection,
	type ProposeTaskInput,
	type ProposeTaskResult,
	type SideEffectIntent,
	type SnapshotOptions,
	type SnapshotResponse,
	type TaskContract,
	type WorkflowControlAction,
	type WorkflowExecutionResult,
	type WorkflowNodeSnapshot,
	type WorkflowProposalInput,
	type WorkflowSnapshot,
} from "./collaborationTypes";
import type { CollaborationRelayPort } from "./collaborationNetwork";

export interface CollaborationWorkflowContext {
	scope: RoomScope;
	getIdentity(): BuddyIdentity;
	now(): Date;
	events: BuddyEvent[];
	rooms: InMemoryRoomStore;
	inbox: InboxProjection;
	projectRooms: Map<string, RoomScope>;
	taskContracts: Map<string, TaskContract>;
	workflows: Map<string, WorkflowSnapshot>;
	workflowRuns: Map<string, AbortController>;
	organization: OrganizationCoordinator;
	network: OpenNetworkCoordinator;
	localRelay?: CollaborationRelayPort;
	relayOutbox?: DurableRelayOutbox;
	relaySyncScheduler?: RelaySyncScheduler;
	sideEffectIntents: Map<string, SideEffectIntent>;
	getCapabilityCards(): CollaborationCapabilityProjection[];
	getProvider(): CapabilityProvider | null;
	getPersonalProvider(): CapabilityProvider | null;
	scopeForTask(input: { projectId?: string; mode: "personal" | "organization"; roomId?: string }): RoomScope;
	allCollaborationEvents(): BuddyEvent[];
	federatedRoomGrantSnapshot(): FederatedRoomGrantProjection[];
	networkProposeService(input: { capabilityId: string; objective: string; dataScopes: string[]; allowedActions?: string[]; artifactTypes: string[]; expiresAt: string }): NetworkMutation<ServiceProposal>;
	writeTaskContracts(): void;
	writeWorkflows(): void;
	appendEvent(event: BuddyEvent): void;
	appendScopedEvent(event: BuddyEvent): void;
	appendEvidenceEvent(bundle: BuddyEvidenceBundle, provider: BuddyIdentity, verifier: BuddyIdentity, executionRef?: BuddyExecutionRef, roomId?: string): void;
	consumeSideEffectIntent(intentId: string, fingerprint: string): SideEffectIntent;
	completeSideEffectIntent(intentId: string, receipt?: string): SideEffectIntent;
	failSideEffectIntent(intentId: string, error: string): SideEffectIntent;
}

export class CollaborationWorkflowOps {
	private lastSnapshotVersion = 0;

	constructor(private readonly ctx: CollaborationWorkflowContext) { }

	getSnapshotVersion(): number {
		return this.lastSnapshotVersion;
	}

	proposeTask(input: ProposeTaskInput & { mode?: "personal" | "organization"; dataScopes?: string[]; artifactTypes?: string[] }): ProposeTaskResult {
		const title = input.title.trim();
		const objective = input.objective.trim();
		if (!title || title.length > 160) throw new Error("task title must contain 1-160 characters");
		if (!objective || objective.length > 20_000) throw new Error("task objective must contain 1-20000 characters");
		const mode = input.mode ?? "personal";
		const agentRef = normalizeAgentRef(input.agentRef);
		if (agentRef?.type === "external-buddy") throw new Error("external Buddy requires network mode");
		if (agentRef?.type === "organization-buddy" && mode !== "organization") throw new Error("organization Buddy requires organization mode");
		if (agentRef?.type === "personal-buddy" && mode !== "personal") throw new Error("personal Buddy requires personal mode");
		if (mode === "organization" && agentRef?.type === "organization-buddy" && !this.ctx.organization.listMembers().some((member) => member.identity.id === agentRef.id && member.active)) {
			throw new Error("organization Buddy must be an active organization member");
		}
		const taskScope = this.ctx.scopeForTask({ projectId: input.projectId, mode, roomId: input.roomId });
		const roomId = taskScope.roomId;
		const dataScopes = normalizeTaskDataScopes(input.dataScopes, roomId);
		const taskId = `task-${randomUUID()}`;
		const identity = this.ctx.getIdentity();
		const result = createTaskProposal(identity, taskScope, {
			title,
			objective,
			capability: input.capability?.trim() || "general",
			taskId,
			eventId: `event-${randomUUID()}`,
			nonce: `propose:${taskId}`,
			createdAt: this.ctx.now().toISOString(),
			mode,
			projectId: input.projectId?.trim() || undefined,
			agentRef,
			executionRef: executionRefFor(taskId, agentRef?.id),
		});
		this.ctx.appendEvent(result.event);
		const executionRef = result.executionRef ?? executionRefFor(taskId, agentRef?.id);
		this.ctx.taskContracts.set(taskId, {
			taskId,
			title,
			objective,
			capability: input.capability?.trim() || "general",
			mode: input.mode ?? "personal",
			dataScopes,
			artifactTypes: input.artifactTypes?.filter(Boolean) ?? ["other"],
			createdAt: this.ctx.now().toISOString(),
			...(input.projectId?.trim() ? { projectId: input.projectId.trim() } : {}),
			roomId,
			contextRefs: normalizeContextRefs(input.contextRefs),
			...(input.capabilityInput ? { capabilityInput: structuredClone(input.capabilityInput) } : {}),
			...(agentRef ? { agentRef } : {}),
			...(input.sideEffectIntentId ? { sideEffectIntentId: input.sideEffectIntentId } : {}),
			...(input.sideEffectFingerprint ? { sideEffectFingerprint: input.sideEffectFingerprint } : {}),
			executionRef,
		});
		this.ctx.writeTaskContracts();
		return { taskId, eventId: result.eventId, status: result.status, roomId, executionRef };
	}

	proposeCollaboration(input: BuddyCollaborationCommand): CollaborationCommandResult {
		const title = input.title.trim();
		const objective = input.objective.trim();
		if (!title || !objective) throw new Error("collaboration command requires title and objective");
		const capability = input.capability?.trim() || "general";
		const agentRef = normalizeAgentRef(input.agentRef);
		if (agentRef?.type === "external-buddy" && input.mode !== "network") throw new Error("external Buddy requires network mode");
		if (agentRef?.type === "organization-buddy" && input.mode !== "organization") throw new Error("organization Buddy requires organization mode");
		if (agentRef?.type === "personal-buddy" && input.mode !== "personal") throw new Error("personal Buddy requires personal mode");
		if (input.mode === "network" && agentRef && agentRef.type !== "external-buddy") throw new Error("network mode requires an external Buddy");
		const projectMode = input.mode === "network" ? "organization" : input.mode;
		const taskScope = input.mode === "network"
			? input.projectId
				? this.ctx.scopeForTask({ projectId: input.projectId, mode: projectMode, roomId: input.roomId })
				: { ...this.ctx.scope }
			: this.ctx.scopeForTask({ projectId: input.projectId, mode: projectMode ?? "personal", roomId: input.roomId });
		const dataScopes = normalizeTaskDataScopes(input.dataScopes, taskScope.roomId);
		const artifactTypes = input.artifactTypes?.map((type) => type.trim()).filter(Boolean) ?? ["other"];
		if (input.mode === "network") {
			const result = this.ctx.networkProposeService({
				capabilityId: capability,
				objective,
				dataScopes,
				artifactTypes,
				expiresAt: input.expiresAt ?? new Date(this.ctx.now().getTime() + 60 * 60_000).toISOString(),
			});
			this.ctx.taskContracts.set(result.value.id, {
				taskId: result.value.id,
				title,
				objective,
				capability,
				dataScopes,
				artifactTypes,
				createdAt: this.ctx.now().toISOString(),
				expiresAt: result.value.expiresAt,
				mode: "network",
				projectId: input.projectId?.trim(),
				roomId: taskScope.roomId,
				...(agentRef ? { agentRef } : {}),
				...(input.sideEffectIntentId ? { sideEffectIntentId: input.sideEffectIntentId } : {}),
				...(input.sideEffectFingerprint ? { sideEffectFingerprint: input.sideEffectFingerprint } : {}),
				executionRef: executionRefFor(result.value.id),
			});
			this.ctx.writeTaskContracts();
			return {
				taskId: result.value.id,
				eventId: result.event.id,
				status: "proposed",
				mode: input.mode,
				...(input.projectId ? { projectId: input.projectId.trim() } : {}),
				executionRef: executionRefFor(result.value.id),
				contract: { dataScopes, artifactTypes, approval: "before_external_commit", execution: "network-proposal" },
				roomId: taskScope.roomId,
			};
		}
		const contextRefs = normalizeContextRefs(input.contextRefs);
		const result = this.proposeTask({ title, objective, capability, roomId: input.roomId, projectId: input.projectId, mode: input.mode, dataScopes, artifactTypes, contextRefs, capabilityInput: input.capabilityInput, agentRef });
		return {
			...result,
			mode: input.mode,
			...(input.projectId ? { projectId: input.projectId } : {}),
			roomId: result.roomId,
			contract: { dataScopes, artifactTypes, approval: "before_external_commit", execution: input.mode === "organization" ? "organization-provider" : "local" },
		};
	}

	private async buildLocalTaskInput(taskId: string, nonceSuffix: "execute" | "workflow"): Promise<OrganizationTaskExecutionInput & { scope: RoomScope; verifierIdentity: BuddyIdentity }> {
		const contract = this.ctx.taskContracts.get(taskId);
		if (!contract || (contract.mode !== "organization" && contract.mode !== "personal")) {
			throw new Error(nonceSuffix === "execute" ? "local collaboration task contract is unavailable" : "workflow node task contract is unavailable");
		}
		const provider = contract.mode === "organization" ? this.ctx.getProvider() : this.ctx.getPersonalProvider();
		if (!provider) throw new Error(`${contract.mode} capability provider is unavailable`);
		const taskScope = this.ctx.scopeForTask({ projectId: contract.projectId, mode: contract.mode, roomId: contract.roomId });
		const capabilities = await provider.list({ ...taskScope, taskId });
		const capability = capabilities.find((candidate) => candidate.id === contract.capability || candidate.id.endsWith(`:${contract.capability}`))
			?? (contract.capability === "general" ? capabilities[0] : undefined);
		if (!capability) throw new Error(`${contract.mode} capability is unavailable: ${contract.capability}`);
		const providerId = capability.providerId;
		const identity = this.ctx.getIdentity();
		if (providerId === identity.id) throw new Error("requester cannot execute as provider");
		const providerSnapshot = (provider as CapabilityProvider & { identitySnapshot?: () => BuddyIdentity; identityForProvider?: (providerId: string) => BuddyIdentity | undefined }).identityForProvider?.(providerId)
			?? (provider as CapabilityProvider & { identitySnapshot?: () => BuddyIdentity }).identitySnapshot?.();
		const providerIdentity: BuddyIdentity = providerSnapshot ? { ...providerSnapshot, status: "working" } : {
			id: providerId,
			handle: providerId,
			displayName: providerId,
			ownerUserId: identity.ownerUserId,
			organizationId: this.ctx.scope.organizationId,
			trustLevel: contract.mode === "personal" ? "local" : "org",
			status: "working",
		};
		const verifierIdentity: BuddyIdentity = {
			id: `${identity.id}-verifier`,
			handle: `${identity.handle}-verifier`,
			displayName: nonceSuffix === "execute" ? "Independent Verifier Buddy" : "Independent Verifier Buddy",
			ownerUserId: identity.ownerUserId,
			organizationId: this.ctx.scope.organizationId,
			trustLevel: contract.mode === "personal" ? "local" : "org",
			status: "idle",
		};
		const executionRef: BuddyExecutionRef = {
			...contract.executionRef,
			executionId: contract.executionRef.executionId || `execution:${taskId}`,
			taskId,
			teamId: contract.executionRef.teamId ?? `team:${taskId}`,
			memberId: contract.agentRef?.id ?? providerId,
		};
		const expiresAt = new Date(this.ctx.now().getTime() + 60 * 60_000).toISOString();
		const envelope: BuddyTaskEnvelope = {
			protocol: "buddy/1.0",
			messageType: "task.propose",
			messageId: `task-message-${taskId}`,
			traceId: `task-trace-${taskId}`,
			taskId,
			nonce: `task:${taskId}:${nonceSuffix}`,
			sender: identity,
			roomRef: taskScope.roomId,
			createdAt: contract.createdAt,
			expiresAt,
			objective: contract.objective,
			capability: capability.id,
			input: { contextRefs: contract.contextRefs, ...(contract.capabilityInput ? { constraints: { capabilityInput: contract.capabilityInput } } : {}) },
			output: { schema: {}, acceptanceTests: [], artifactTypes: contract.artifactTypes },
			policy: {
				dataScopes: contract.dataScopes,
				allowedActions: capability.id.startsWith("calendar:") ? ["read:room", "write:artifact", "write:calendar"] : ["read:room", "write:artifact"],
				forbiddenActions: ["external:send"],
				approval: capability.id.startsWith("calendar:") ? "before_external_commit" : "never",
				allowDelegation: true,
				maxDelegationDepth: 1,
				retention: "task",
				expiresAt,
			},
			delivery: { acceptedArtifactTypes: contract.artifactTypes, retention: "task", redactionRequired: true },
			...(nonceSuffix === "execute" && contract.sideEffectIntentId ? { sideEffectIntentId: contract.sideEffectIntentId, sideEffectFingerprint: contract.sideEffectFingerprint } : {}),
			executionRef,
		};
		const verifier: TaskVerifier = {
			id: verifierIdentity.id,
			identity: verifierIdentity,
			verify: async (bundle: BuddyEvidenceBundle) => ({ accepted: bundle.artifacts.length > 0 && bundle.evidence.length > 0 }),
		};
		return {
			scope: taskScope,
			envelope,
			providerId,
			providerIdentity,
			provider,
			verifier,
			verifierIdentity,
			requester: identity,
			approvalGranted: (id, actions) => this.ctx.organization.isApprovalGranted(id, actions),
			...(nonceSuffix === "execute" && contract.sideEffectIntentId ? {
				sideEffectIntentRequired: true,
				consumeSideEffectIntent: (id: string, fingerprint: string) => { this.ctx.consumeSideEffectIntent(id, fingerprint); },
				completeSideEffectIntent: (id: string, receipt?: string) => { this.ctx.completeSideEffectIntent(id, receipt); },
				failSideEffectIntent: (id: string, error: string) => { this.ctx.failSideEffectIntent(id, error); },
			} : {}),
		};
	}

	async executeCollaborationTask(taskId: string): Promise<CollaborationExecutionResult> {
		const input = await this.buildLocalTaskInput(taskId, "execute");
		const result = await new OrganizationTaskExecutor({ scope: input.scope, now: () => this.ctx.now().toISOString(), emit: (event) => this.ctx.appendScopedEvent(event) }).execute(input);
		const resolvedExecutionRef = result.executionRef ?? input.envelope.executionRef;
		if (result.bundle) this.ctx.appendEvidenceEvent(result.bundle, input.providerIdentity, input.verifierIdentity, resolvedExecutionRef);
		return {
			taskId,
			status: result.status,
			providerId: input.providerId,
			verifierId: input.verifierIdentity.id,
			executionRef: resolvedExecutionRef,
			bundleDigest: result.bundle?.bundleDigest,
			artifactIds: result.bundle?.artifacts.map((artifact) => artifact.id) ?? [],
			evidenceCount: result.bundle?.evidence.length ?? 0,
		};
	}

	proposeWorkflow(input: WorkflowProposalInput): WorkflowSnapshot {
		const title = input.title.trim();
		if (!title || title.length > 160) throw new Error("workflow title must contain 1-160 characters");
		if (input.nodes.length === 0 || input.nodes.length > 32) throw new Error("workflow must contain 1-32 nodes");
		const ids = new Set<string>();
		for (const node of input.nodes) {
			if (!/^[A-Za-z0-9._-]{1,80}$/u.test(node.id) || ids.has(node.id)) throw new Error("workflow node ids must be unique and valid");
			ids.add(node.id);
		}
		for (const node of input.nodes) {
			for (const dependency of node.dependsOn ?? []) if (!ids.has(dependency) || dependency === node.id) throw new Error(`workflow dependency is invalid: ${node.id} -> ${dependency}`);
		}
		const workflowId = `workflow-${randomUUID()}`;
		const nodeSnapshots: WorkflowNodeSnapshot[] = input.nodes.map((node) => {
			if (node.crossNetwork) {
				if (!node.capability?.trim()) throw new Error("cross-network node requires capability");
				if (input.mode === "organization") throw new Error("cross-network nodes require personal mode in the current phase");
				const proposal = this.ctx.networkProposeService({
					capabilityId: node.capability.trim(),
					objective: node.objective?.trim() || title,
					dataScopes: node.dataScopes?.length ? node.dataScopes : [`room:${this.ctx.scope.roomId}`],
					artifactTypes: node.artifactTypes?.length ? node.artifactTypes : ["other"],
					expiresAt: new Date(this.ctx.now().getTime() + 60 * 60_000).toISOString(),
				});
				this.ctx.taskContracts.set(proposal.value.id, {
					taskId: proposal.value.id,
					title: node.title?.trim() || `${title} · ${node.id}`,
					objective: node.objective?.trim() || title,
					capability: node.capability.trim(),
					dataScopes: node.dataScopes?.length ? [...node.dataScopes] : [`room:${this.ctx.scope.roomId}`],
					artifactTypes: node.artifactTypes?.length ? node.artifactTypes : ["other"],
					createdAt: this.ctx.now().toISOString(),
					expiresAt: new Date(this.ctx.now().getTime() + 60 * 60_000).toISOString(),
					mode: "network",
					...(node.projectId ?? input.projectId ? { projectId: node.projectId ?? input.projectId } : {}),
					roomId: node.roomId ?? this.ctx.scope.roomId,
					...(node.agentRef ? { agentRef: normalizeAgentRef(node.agentRef) } : {}),
					...(node.sideEffectIntentId ? { sideEffectIntentId: node.sideEffectIntentId, sideEffectFingerprint: node.sideEffectFingerprint } : {}),
					executionRef: executionRefFor(proposal.value.id, proposal.value.awardedBidId),
				});
				this.ctx.writeTaskContracts();
				return {
					id: node.id,
					taskId: proposal.value.id,
					dependsOn: [...(node.dependsOn ?? [])],
					title: node.title?.trim() || `${title} · ${node.id}`,
					status: "pending",
					...(node.agentRef ? { agentRef: normalizeAgentRef(node.agentRef) } : {}),
					capability: node.capability.trim(),
					projectId: node.projectId ?? input.projectId,
					roomId: node.roomId ?? this.ctx.scope.roomId,
					dataScopes: node.dataScopes ? [...node.dataScopes] : undefined,
					...(node.sideEffectIntentId ? { sideEffectIntentId: node.sideEffectIntentId, sideEffectFingerprint: node.sideEffectFingerprint } : {}),
				};
			}
			const task = this.proposeCollaboration({
				mode: input.mode,
				title: node.title?.trim() || `${title} · ${node.id}`,
				objective: node.objective?.trim() || title,
				capability: node.capability,
				projectId: node.projectId ?? input.projectId,
				roomId: node.roomId,
				contextRefs: node.contextRefs,
				dataScopes: node.dataScopes,
				artifactTypes: node.artifactTypes,
				capabilityInput: node.capabilityInput,
				agentRef: node.agentRef,
				sideEffectIntentId: node.sideEffectIntentId,
				sideEffectFingerprint: node.sideEffectFingerprint,
			});
			const contract = this.ctx.taskContracts.get(task.taskId);
			return {
				id: node.id,
				taskId: task.taskId,
				dependsOn: [...(node.dependsOn ?? [])],
				title: node.title?.trim() || `${title} · ${node.id}`,
				status: "pending",
				...(contract && contract.mode !== "network" && contract.agentRef ? { agentRef: structuredClone(contract.agentRef) } : {}),
				capability: contract?.capability,
				projectId: contract?.projectId,
				roomId: contract?.roomId,
				dataScopes: contract?.dataScopes ? [...contract.dataScopes] : undefined,
				...(contract?.sideEffectIntentId ? { sideEffectIntentId: contract.sideEffectIntentId, sideEffectFingerprint: contract.sideEffectFingerprint } : {}),
			};
		});
		const now = this.ctx.now().toISOString();
		const snapshot: WorkflowSnapshot = { workflowId, title, mode: input.mode, ...(input.projectId ? { projectId: input.projectId } : {}), status: "proposed", nodes: nodeSnapshots, createdAt: now, updatedAt: now };
		this.ctx.workflows.set(workflowId, snapshot);
		this.ctx.writeWorkflows();
		return structuredClone(snapshot);
	}

	private appendWorkflowEvent(workflow: WorkflowSnapshot, kind: string, reason?: string): void {
		this.ctx.appendScopedEvent(createEvent({
			id: `workflow-event-${workflow.workflowId}-${workflow.updatedAt}-${kind}`,
			communityId: this.ctx.scope.communityId,
			organizationId: this.ctx.scope.organizationId,
			roomId: this.ctx.scope.roomId,
			kind,
			actor: this.ctx.getIdentity(),
			subject: workflow.title,
			nonce: `workflow:${workflow.workflowId}:${workflow.updatedAt}:${kind}`,
			createdAt: workflow.updatedAt,
			payload: { workflowId: workflow.workflowId, status: workflow.status, nodeIds: workflow.nodes.map((node) => node.id), ...(reason ? { reason } : {}) },
		}));
	}

	controlWorkflow(input: { workflowId: string; action: WorkflowControlAction; reason?: string }): WorkflowSnapshot {
		const workflow = this.ctx.workflows.get(input.workflowId);
		if (!workflow) throw new Error("workflow not found");
		const reason = input.reason?.trim() || undefined;
		if (input.action === "pause" && workflow.status !== "running") throw new Error("only a running workflow can be paused");
		if (input.action === "resume" && workflow.status !== "paused") throw new Error("only a paused workflow can be resumed");
		if (input.action === "cancel" && ["accepted", "rejected", "failed", "cancelled"].includes(workflow.status)) throw new Error("workflow is already terminal");
		if (input.action === "takeover" && workflow.status === "accepted") throw new Error("accepted workflow cannot be taken over");
		if (input.action === "revision" && workflow.status === "running") throw new Error("running workflow must be paused before revision");
		if (input.action === "pause" || input.action === "cancel") this.ctx.workflowRuns.get(input.workflowId)?.abort();
		workflow.control = { state: input.action, actorId: this.ctx.getIdentity().id, updatedAt: this.ctx.now().toISOString(), ...(reason ? { reason } : {}) };
		if (input.action === "pause") workflow.status = "paused";
		if (input.action === "cancel") workflow.status = "cancelled";
		if (input.action === "resume" || input.action === "takeover" || input.action === "revision") workflow.status = "proposed";
		workflow.updatedAt = this.ctx.now().toISOString();
		this.ctx.writeWorkflows();
		this.appendWorkflowEvent(workflow, `workflow.${input.action}`, reason);
		return structuredClone(workflow);
	}

	async executeWorkflow(workflowId: string): Promise<WorkflowExecutionResult> {
		const workflow = this.ctx.workflows.get(workflowId);
		if (!workflow) throw new Error("workflow not found");
		if (workflow.status === "running") throw new Error("workflow is already running");
		if (workflow.status === "cancelled" || workflow.status === "accepted") throw new Error("workflow is terminal");
		workflow.status = "running";
		workflow.updatedAt = this.ctx.now().toISOString();
		this.ctx.writeWorkflows();
		this.appendWorkflowEvent(workflow, "workflow.started");
		const controller = new AbortController();
		this.ctx.workflowRuns.set(workflowId, controller);
		const executionNodes = await Promise.all(
			workflow.nodes.map(async (node): Promise<OrganizationWorkflowNode> => ({
				id: node.id,
				dependsOn: node.dependsOn,
				execution: await this.buildLocalTaskInput(node.taskId, "workflow"),
			})),
		);
		const seeds = workflow.nodes.filter((node) => node.status === "accepted").map((node) => ({ id: node.id, status: "accepted" as const }));
		const result = await new OrganizationWorkflowExecutor({ scope: this.ctx.scope, now: () => this.ctx.now().toISOString(), emit: (event) => this.ctx.appendScopedEvent(event) }).execute(workflowId, executionNodes, controller.signal, seeds);
		const executionByNode = new Map(executionNodes.map((node) => [node.id, node.execution]));
		const resultNodes = result.nodes.map((node) => {
			const snapshot = workflow.nodes.find((candidate) => candidate.id === node.id)!;
			const execution = node.result;
			const executionInput = executionByNode.get(node.id);
			if (execution?.bundle && executionInput) this.ctx.appendEvidenceEvent(execution.bundle, executionInput.providerIdentity, executionInput.verifier.identity, execution.executionRef ?? executionInput.envelope.executionRef);
			const executionProjection = execution?.bundle
				? { taskId: snapshot.taskId, status: execution.status, executionRef: execution.executionRef ?? this.ctx.taskContracts.get(snapshot.taskId)?.executionRef, providerId: execution.bundle.providerId, verifierId: execution.bundle.verification?.verifierId, bundleDigest: execution.bundle.bundleDigest, artifactIds: execution.bundle.artifacts.map((artifact) => artifact.id), evidenceCount: execution.bundle.evidence.length }
				: undefined;
			return { ...snapshot, status: node.status, ...(executionProjection ? { execution: executionProjection, providerId: executionProjection.providerId } : {}), ...(node.reason ? { reason: node.reason } : {}) };
		});
		const resultStatus: WorkflowExecutionResult["status"] = workflow.control?.state === "cancel" ? "blocked" : result.status;
		workflow.nodes = resultNodes;
		workflow.status = workflow.control?.state === "cancel" ? "cancelled" : workflow.control?.state === "pause" ? "paused" : resultStatus;
		workflow.updatedAt = this.ctx.now().toISOString();
		this.ctx.writeWorkflows();
		this.ctx.workflowRuns.delete(workflowId);
		this.appendWorkflowEvent(workflow, `workflow.${workflow.status}`);
		return { workflowId, status: resultStatus, nodes: resultNodes };
	}

	capabilityFromCard(card: CollaborationCapabilityProjection, provider: CapabilityProvider | null, providerIdOverride?: string): BuddyCapability {
		const providerId = providerIdOverride ?? card.providerId ?? (provider as (CapabilityProvider & { identitySnapshot?: () => BuddyIdentity; identityForProvider?: (providerId: string) => BuddyIdentity | undefined }) | null)?.identityForProvider?.(card.providerId ?? "")?.id ?? (provider as (CapabilityProvider & { identitySnapshot?: () => BuddyIdentity }) | null)?.identitySnapshot?.().id ?? "buddy-org-runner";
		return {
			id: card.id,
			providerId,
			description: card.name,
			inputSchema: {},
			outputSchema: {},
			procedure: [],
			allowedDataScopes: [`room:${this.ctx.scope.roomId}`, "room:project-*", "public:brief"],
			forbiddenDataScopes: ["credential:vault", "secret:prompt"],
			allowedActions: ["read:room", "write:artifact"],
			forbiddenActions: ["external:send", "purchase"],
			acceptanceTests: [],
			requiredApproval: card.contract.approval === "before-external-commit" ? "before_external_commit" : "never",
			allowDelegation: true,
			maxDelegationDepth: 1,
			visibility: card.visibility === "organization" ? "org" : "private",
		};
	}

	async invokeMcpCapability(input: { capabilityId: string; args: Record<string, unknown> }): Promise<unknown> {
		const capabilityCards = this.ctx.getCapabilityCards();
		const card = capabilityCards.find((entry) => entry.id === input.capabilityId);
		if (!card) throw new Error(`unknown capability: ${input.capabilityId}`);
		const provider: CapabilityProvider | null = card.visibility === "local" ? this.ctx.getPersonalProvider() : this.ctx.getProvider();
		if (!provider) throw new Error(`no provider registered for capability visibility: ${card.visibility}`);
		const identity = this.ctx.getIdentity();
		const capability = this.capabilityFromCard(card, provider, identity.id);
		const expiresAt = new Date(this.ctx.now().getTime() + 60 * 60_000).toISOString();
		const envelope: BuddyTaskEnvelope = {
			protocol: "buddy/1.0",
			messageType: "task.propose",
			messageId: `mcp-${randomUUID()}`,
			traceId: `mcp-trace-${input.capabilityId}`,
			taskId: `mcp-${input.capabilityId}-${Date.now()}`,
			nonce: `mcp:${input.capabilityId}:${randomUUID()}`,
			sender: identity,
			roomRef: this.ctx.scope.roomId,
			createdAt: this.ctx.now().toISOString(),
			expiresAt,
			objective: `MCP tool call: ${input.capabilityId}`,
			capability: capability.id,
			input: { contextRefs: [], ...(input.args ? { constraints: { capabilityInput: input.args } } : {}) },
			output: { schema: {}, acceptanceTests: [], artifactTypes: ["other"] },
			policy: {
				dataScopes: [`room:${this.ctx.scope.roomId}`],
				allowedActions: ["read:room"],
				forbiddenActions: ["external:send", "purchase"],
				approval: capability.requiredApproval,
				allowDelegation: capability.allowDelegation,
				maxDelegationDepth: capability.maxDelegationDepth,
				retention: "task",
				expiresAt,
			},
			delivery: { acceptedArtifactTypes: ["other"], retention: "task", redactionRequired: true },
		};
		return provider.invoke({ capability, envelope });
	}

	private computeSnapshotVersion(events: ReadonlyArray<unknown>, inbox: ReadonlyArray<unknown>, workflows: ReadonlyArray<{ updatedAt?: string }>): number {
		let hash = 0xcbf29ce484222325n;
		const prime = 0x100000001b3n;
		const mask = (1n << 64n) - 1n;
		const mix = (value: bigint) => { hash = ((hash ^ (value & mask)) * prime) & mask; };
		mix(BigInt(events.length));
		mix(BigInt(inbox.length));
		mix(BigInt(workflows.length));
		if (workflows.length > 0) {
			const latest = workflows.reduce((acc, w) => (w.updatedAt && (!acc || w.updatedAt > acc) ? w.updatedAt : acc), "");
			if (latest) {
				let i = 0;
				for (const ch of latest) {
					mix(BigInt(ch.charCodeAt(0)) << BigInt((i % 8) * 8));
					i += 1;
				}
			}
		}
		return Number(hash);
	}

	snapshot(opts?: SnapshotOptions): SnapshotResponse {
		this.ctx.network.refreshAgentCardStatuses();
		const identity = this.ctx.getIdentity();
		const events = this.ctx.allCollaborationEvents();
		this.ctx.inbox.rebuild(events, identity.id, { communityId: this.ctx.scope.communityId, organizationId: this.ctx.scope.organizationId });
		const rooms = [this.ctx.scope, ...this.ctx.projectRooms.values()].map((scope) => {
			const room = this.ctx.rooms.get(scope);
			if (!room) throw new Error(`local collaboration room is unavailable: ${scope.roomId}`);
			return { room, memberCount: this.ctx.rooms.listMembers(scope).length, channelCount: this.ctx.rooms.listChannels(scope).length, members: this.ctx.rooms.listMembers(scope) };
		});
		const inboxList = this.ctx.inbox.list(identity.id, { communityId: this.ctx.scope.communityId, organizationId: this.ctx.scope.organizationId });
		const workflowList = [...this.ctx.workflows.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)).map((workflow) => structuredClone(workflow));
		const since = opts?.since;
		const slicedEvents = typeof since === "number" ? events.slice(since) : events;
		const hasMoreEvents = typeof since === "number" ? events.length > since + slicedEvents.length : false;
		const baseData: CollaborationSnapshot = {
			protocol: "buddy/1.0",
			mode: "local-first",
			collaborationManifest: buildCollaborationManifest(),
			identity: structuredClone({ ...identity, status: this.ctx.rooms.getPresence(this.ctx.scope, identity.id, new Date().toISOString())?.status ?? "offline" }),
			rooms,
			inbox: inboxList,
			tasks: projectTasks(events),
			workflows: workflowList,
			activity: slicedEvents.slice(-20).reverse().map((event) => {
				const payload = event.payload && typeof event.payload === "object" ? event.payload as { executionRef?: unknown } : undefined;
				const executionRef = payload?.executionRef && typeof payload.executionRef === "object" ? payload.executionRef as BuddyExecutionRef : undefined;
				return { id: event.id, kind: event.kind, subject: event.subject, createdAt: event.createdAt, ...(event.taskId ? { taskId: event.taskId } : {}), roomId: event.roomId, ...(executionRef ? { executionRef: structuredClone(executionRef) } : {}) };
			}),
			capabilities: { local: 0, room: 0, organization: 0, directory: 0 },
			capabilityCards: structuredClone(this.ctx.getCapabilityCards()),
			mcpCapabilities: [],
			policy: {
				dataScopes: [...new Set(rooms.map(({ room }) => `room:${room.id}`))],
				allowedActions: ["read:room", "write:artifact", "propose:task"],
				forbiddenActions: ["purchase", "delete:production", "external:send"],
				approval: "before_external_commit",
				expiresAt: new Date(this.ctx.now().getTime() + 60 * 60_000).toISOString(),
			},
			organization: {
				id: this.ctx.scope.organizationId!,
				members: this.ctx.organization.listMembers(),
				delegations: this.ctx.organization.listDelegations(),
				approvals: this.ctx.organization.listApprovals(),
				taskControls: this.ctx.organization.listTaskControls(),
			},
			federatedRoomGrants: this.ctx.federatedRoomGrantSnapshot(),
			sideEffectIntents: [...this.ctx.sideEffectIntents.values()].map((intent) => structuredClone(intent)),
			network: this.ctx.network.snapshot(),
			relay: {
				status: this.ctx.localRelay?.status ?? "local",
				...(this.ctx.relaySyncScheduler ? { sync: this.ctx.relaySyncScheduler.getStatus() } : {}),
				pending: this.ctx.relayOutbox?.pending() ?? [],
			},
			updatedAt: this.ctx.now().toISOString(),
		};
		const version = this.computeSnapshotVersion(events, inboxList, workflowList);
		this.lastSnapshotVersion = version;
		return { version, data: baseData, hasMore: { events: hasMoreEvents, inbox: false } };
	}
}
