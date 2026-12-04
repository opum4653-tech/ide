/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@ninide/storage";
import {
	createEvent,
	type BuddyAgentCard,
	type BuddyCapability,
	type BuddyCollaborationCommand,
	type BuddyCollaborationManifest,
	type BuddyEvent,
	type BuddyEvidenceBundle,
	type BuddyExecutionRef,
	type BuddyIdentity,
	type BuddyRoomMember,
	type CapabilityProvider,
	type FederatedRoomGrant,
} from "@ninide/collaboration-protocol";
import {
	OrganizationCoordinator,
	type ApprovalRequest,
	type DelegationGrant,
	type OrganizationMember,
	type TaskControlProjection,
} from "@ninide/collaboration-coordinator";
import {
	agentCardKeyRef,
	createEd25519AgentCardVerifier,
	DurableRelayOutbox,
	JsonAgentCardTrustStore,
	JsonAgentDirectoryAdapter,
	JsonRelayOutboxStore,
	JsonRelaySyncCursorStore,
	LocalRelay,
	OpenNetworkCoordinator,
	RelaySyncScheduler,
	verifyEd25519FederatedRoomGrant,
	verifyFederatedRoomGrant,
	type AgentCardTrustStore,
	type LocalRelayEndpoint,
	type NetworkCapabilityAgreement,
	type NetworkMutation,
	type NetworkSnapshot,
	type NetworkTrustRootProjection,
	type PeerTrust,
	type RelayOutboxRetryResult,
	type RemoteRelayTransport,
	type ServiceBid,
	type ServiceOffer,
	type ServiceProposal,
} from "@ninide/collaboration-network";
import { InboxProjection, type InboxCursor } from "@ninide/collaboration-inbox";
import { InMemoryRoomStore, type RoomScope } from "@ninide/collaboration-room";
import { createPublicKey, randomUUID, type KeyLike } from "node:crypto";
import { dirname, join } from "node:path";
import {
	buildCollaborationManifest,
	collaborationRoomId,
	LOCAL_IDENTITY,
	LOCAL_SCOPE,
	localRoom,
	taskRoomId,
	type AddOrganizationMemberInput,
	type CollaborationActivityProjection,
	type CollaborationCapabilityProjection,
	type CollaborationCommandResult,
	type CollaborationExecutionResult,
	type CollaborationSnapshot,
	type CollaborationTaskProjection,
	type CollaborationUpdate,
	type FederatedGrantOperation,
	type FederatedRoomGrantProjection,
	type GrantDelegationInput,
	type IssueFederatedRoomGrantInput,
	type McpCapabilityGovernanceProjection,
	type NetworkDeliveryResult,
	type OrganizationRoomMemberInput,
	type ProposeTaskInput,
	type ProposeTaskResult,
	type RegisterNetworkPeerInput,
	type SharedEmailThreadInput,
	type SharedEmailThreadResult,
	type SideEffectIntent,
	type SnapshotOptions,
	type SnapshotResponse,
	type TaskContract,
	type WorkflowControlAction,
	type WorkflowControlProjection,
	type WorkflowExecutionResult,
	type WorkflowNodeInput,
	type WorkflowNodeSnapshot,
	type WorkflowProposalInput,
	type WorkflowSnapshot,
} from "./collaborationTypes";
import {
	CollaborationStorage,
	readEventsFile,
	readOrCreateGrantSigningPrivateKey,
	readOrCreateGrantSigningSecret,
	readTaskContractsFile,
	readWorkflowsFile,
} from "./collaborationStorage";
import { CollaborationSideEffects, restoreSideEffectIntentsFromEvents } from "./collaborationSideEffects";
import { CollaborationNetworkOps, type CollaborationRelayPort } from "./collaborationNetwork";
import { CollaborationWorkflowOps } from "./collaborationWorkflows";

export type {
	AddOrganizationMemberInput,
	CollaborationActivityProjection,
	CollaborationCapabilityProjection,
	CollaborationCommandResult,
	CollaborationExecutionResult,
	CollaborationSnapshot,
	CollaborationTaskProjection,
	CollaborationUpdate,
	FederatedGrantOperation,
	FederatedRoomGrantProjection,
	GrantDelegationInput,
	IssueFederatedRoomGrantInput,
	McpCapabilityGovernanceProjection,
	NetworkDeliveryResult,
	OrganizationRoomMemberInput,
	ProposeTaskInput,
	ProposeTaskResult,
	RegisterNetworkPeerInput,
	SharedEmailThreadInput,
	SharedEmailThreadResult,
	SideEffectIntent,
	SnapshotOptions,
	SnapshotResponse,
	WorkflowControlAction,
	WorkflowControlProjection,
	WorkflowExecutionResult,
	WorkflowNodeInput,
	WorkflowNodeSnapshot,
	WorkflowProposalInput,
	WorkflowSnapshot,
};

export interface CollaborationRuntimeOptions {
	storagePath?: string;
	now?: () => Date;
	localRelay?: CollaborationRelayPort;
	relay?: CollaborationRelayPort;
	relayOutbox?: DurableRelayOutbox;
	relaySync?: { enabled?: boolean; intervalMs?: number; maxBackoffMs?: number };
	relayCapabilitySecret?: string;
	identity?: BuddyIdentity;
	scope?: RoomScope;
	verifyAgentCard?: (card: BuddyAgentCard) => boolean;
	agentCardTrustStore?: AgentCardTrustStore;
	grantSigningSecret?: string;
	grantSigningPrivateKey?: KeyLike;
}

export class CollaborationRuntime {
	readonly ready: Promise<void> = Promise.resolve();
	private readonly rooms = new InMemoryRoomStore();
	private readonly inbox = new InboxProjection();
	private identity: BuddyIdentity;
	private readonly scope: RoomScope;
	private readonly storagePath: string;
	private readonly now: () => Date;
	private readonly events: BuddyEvent[];
	private readonly taskContracts: Map<string, TaskContract>;
	private readonly workflows: Map<string, WorkflowSnapshot>;
	private readonly workflowRuns = new Map<string, AbortController>();
	private readonly projectRooms = new Map<string, RoomScope>();
	private readonly organization: OrganizationCoordinator;
	private readonly federatedRoomGrants = new Map<string, FederatedRoomGrant>();
	private readonly grantSigningSecret?: string;
	private readonly grantSigningPrivateKey?: KeyLike;
	private readonly grantSigningKeyRef?: string;
	private readonly network: OpenNetworkCoordinator;
	private readonly localRelay?: CollaborationRelayPort;
	private readonly relayOutbox?: DurableRelayOutbox;
	private readonly relaySyncScheduler?: RelaySyncScheduler;
	private readonly agentCardTrustStore: AgentCardTrustStore;
	private readonly networkDeliveryRuns = new Map<string, Promise<void>>();
	private readonly updateListeners = new Set<(update: CollaborationUpdate) => void>();
	private provider: CapabilityProvider | null = null;
	private personalProvider: CapabilityProvider | null = null;
	private capabilityCards: CollaborationCapabilityProjection[] = [];
	private providerCapabilityCards: CollaborationCapabilityProjection[] = [];
	private readonly sideEffectIntents = new Map<string, SideEffectIntent>();
	private readonly storage: CollaborationStorage;
	private readonly sideEffects: CollaborationSideEffects;
	private readonly networkOps: CollaborationNetworkOps;
	private readonly workflowOps: CollaborationWorkflowOps;

	constructor(options: CollaborationRuntimeOptions = {}) {
		this.storagePath = options.storagePath ?? join(agentHome(), "ninide-collaboration", "events.jsonl");
		const cursorPath = `${this.storagePath}.cursor.json`;
		const contractsPath = `${this.storagePath}.contracts.json`;
		const workflowsPath = `${this.storagePath}.workflows.json`;
		const outboxPath = `${this.storagePath}.outbox.json`;
		this.agentCardTrustStore = options.agentCardTrustStore ?? new JsonAgentCardTrustStore(join(dirname(this.storagePath), "agent-card-trust.json"));
		this.now = options.now ?? (() => new Date());
		this.scope = structuredClone(options.scope ?? LOCAL_SCOPE);
		this.identity = structuredClone(options.identity ?? LOCAL_IDENTITY);
		const configuredGrantSecret = options.grantSigningSecret ?? process.env.NINIDE_FEDERATED_GRANT_SECRET;
		this.grantSigningPrivateKey = options.grantSigningPrivateKey ?? (configuredGrantSecret ? undefined : readOrCreateGrantSigningPrivateKey(this.storagePath));
		if (this.grantSigningPrivateKey) this.grantSigningKeyRef = agentCardKeyRef(createPublicKey(this.grantSigningPrivateKey));
		this.grantSigningSecret = configuredGrantSecret;
		const relayCapabilitySecret = options.relayCapabilitySecret ?? process.env.NINIDE_RELAY_CAPABILITY_SECRET;
		this.localRelay = options.relay ?? options.localRelay;
		this.localRelay?.setRoomGrantVerifier?.((grant, expected) => {
			if (grant.signature?.algorithm === "Ed25519") return verifyEd25519FederatedRoomGrant(grant, (keyRef) => this.resolveGrantPublicKey(keyRef), expected, this.now().toISOString());
			return verifyFederatedRoomGrant(grant, this.grantSigningSecret!, expected, this.now().toISOString());
		});
		this.relayOutbox = this.localRelay
			? options.relayOutbox ?? new DurableRelayOutbox({ relay: this.localRelay, store: new JsonRelayOutboxStore(outboxPath), now: () => this.now().toISOString() })
			: undefined;
		this.events = readEventsFile(this.storagePath);
		this.taskContracts = readTaskContractsFile(contractsPath);
		this.workflows = readWorkflowsFile(workflowsPath);
		this.storage = new CollaborationStorage(this.storagePath, cursorPath, contractsPath, workflowsPath, this.taskContracts, this.workflows, this.identity.id);
		this.network = new OpenNetworkCoordinator({
			communityId: this.scope.communityId,
			localIdentity: this.identity,
			initialEvents: this.events,
			now: () => this.now().toISOString(),
			emit: (event) => this.appendEvent(event),
			verifyAgentCard: options.verifyAgentCard ?? createEd25519AgentCardVerifier((keyRef, card) => this.agentCardTrustStore.resolvePublicKey(keyRef, card)),
			trustRoots: () => this.agentCardTrustRoots(),
			directoryAdapter: new JsonAgentDirectoryAdapter(join(dirname(this.storagePath), "agent-directory.json")),
		});
		const localRevocationAwareRelay = this.localRelay && "applyLocalRevocations" in this.localRelay
			? this.localRelay as CollaborationRelayPort & { applyLocalRevocations: (records: readonly import("@ninide/collaboration-network").RelayRevocationRecord[]) => void }
			: undefined;
		localRevocationAwareRelay?.applyLocalRevocations(this.network.snapshot().authorityRevocations);
		const remoteRelay = this.localRelay && "syncAuthorityState" in this.localRelay
			? this.localRelay as CollaborationRelayPort & Pick<RemoteRelayTransport, "syncAuthorityState">
			: undefined;
		if (remoteRelay && options.relaySync?.enabled) {
			this.relaySyncScheduler = new RelaySyncScheduler({
				transport: remoteRelay,
				cursorStore: new JsonRelaySyncCursorStore(`${this.storagePath}.relay-sync.json`),
				intervalMs: options.relaySync.intervalMs,
				maxBackoffMs: options.relaySync.maxBackoffMs,
				now: this.now,
				onSync: async (result) => {
					for (const revocation of result.revocations) {
						this.network.applyAuthorityRevocation(revocation);
						if (revocation.kind === "room-grant" && this.federatedRoomGrants.has(revocation.identifier)) this.revokeFederatedRoomGrant(revocation.identifier);
					}
					for (const presence of result.presences) {
						if (presence.lease.communityId !== this.scope.communityId || !this.network.directory.get(presence.lease.identityId)) continue;
						this.network.setPeerPresence(presence.lease.identityId, presence.status === "active" ? presence.lease : undefined);
					}
					this.network.refreshAgentCardStatuses();
				},
			});
		}
		const cursor = this.storage.readCursor();
		if (cursor) this.inbox.restoreCursor(cursor);
		const created = this.rooms.create(this.scope, localRoom(this.scope, this.identity), this.identity);
		this.persistIfMissing(created.event);
		this.rooms.setPresence(this.scope, { agentId: this.identity.id, bodyId: "electron-local-body", status: "idle", startedAt: created.event.createdAt, lastHeartbeatAt: created.event.createdAt, expiresAt: new Date(this.now().getTime() + 60_000).toISOString() }, this.identity);
		const presenceEvent = this.rooms.queryEvents(this.scope).find((event) => event.kind === "agent.presence");
		if (presenceEvent) this.persistIfMissing(presenceEvent);
		for (const contract of this.taskContracts.values()) {
			if (contract.projectId) this.ensureProjectRoom(contract.projectId, contract.mode === "personal" ? "personal" : "organization", contract.roomId);
		}
		this.organization = new OrganizationCoordinator({ scope: this.scope, owner: this.identity, initialEvents: this.events, emit: (event) => this.appendEvent(event), now: () => this.now().toISOString() });
		this.sideEffects = new CollaborationSideEffects({
			scope: this.scope,
			getIdentity: () => this.identity,
			now: this.now,
			events: this.events,
			taskContracts: this.taskContracts,
			organization: this.organization,
			sideEffectIntents: this.sideEffectIntents,
			knownRoom: (roomId) => this.knownRoom(roomId),
			proposeTask: (input) => this.proposeTask(input),
			requestApproval: (input) => this.requestApproval(input),
			decideApproval: (input) => this.decideApproval(input),
			writeTaskContracts: () => this.storage.scheduleContractsWrite(),
			appendScopedEvent: (event) => this.appendScopedEvent(event),
		});
		this.networkOps = new CollaborationNetworkOps({
			scope: this.scope,
			getIdentity: () => this.identity,
			now: this.now,
			events: this.events,
			taskContracts: this.taskContracts,
			projectRooms: this.projectRooms,
			federatedRoomGrants: this.federatedRoomGrants,
			sideEffectIntents: this.sideEffectIntents,
			networkDeliveryRuns: this.networkDeliveryRuns,
			network: this.network,
			localRelay: this.localRelay,
			relayOutbox: this.relayOutbox,
			grantSigningSecret: this.grantSigningSecret,
			grantSigningPrivateKey: this.grantSigningPrivateKey,
			grantSigningKeyRef: this.grantSigningKeyRef,
			relayCapabilitySecret,
			ensureProjectRoom: (projectId, mode, roomId) => this.ensureProjectRoom(projectId, mode, roomId),
			appendEvent: (event) => this.appendEvent(event),
			appendScopedEvent: (event) => this.appendScopedEvent(event),
			appendEvidenceEvent: (bundle, provider, verifier, executionRef, roomId) => this.appendEvidenceEvent(bundle, provider, verifier, executionRef, roomId),
			consumeSideEffectIntent: (id, fp) => this.consumeSideEffectIntent(id, fp),
			completeSideEffectIntent: (id, receipt) => this.completeSideEffectIntent(id, receipt),
			failSideEffectIntent: (id, err) => this.failSideEffectIntent(id, err),
		});
		this.workflowOps = new CollaborationWorkflowOps({
			scope: this.scope,
			getIdentity: () => this.identity,
			now: this.now,
			events: this.events,
			rooms: this.rooms,
			inbox: this.inbox,
			projectRooms: this.projectRooms,
			taskContracts: this.taskContracts,
			workflows: this.workflows,
			workflowRuns: this.workflowRuns,
			organization: this.organization,
			network: this.network,
			localRelay: this.localRelay,
			relayOutbox: this.relayOutbox,
			relaySyncScheduler: this.relaySyncScheduler,
			sideEffectIntents: this.sideEffectIntents,
			getCapabilityCards: () => this.capabilityCards,
			getProvider: () => this.provider,
			getPersonalProvider: () => this.personalProvider,
			scopeForTask: (input) => this.scopeForTask(input),
			allCollaborationEvents: () => this.allCollaborationEvents(),
			federatedRoomGrantSnapshot: () => this.federatedRoomGrantSnapshot(),
			networkProposeService: (input) => this.networkProposeService(input),
			writeTaskContracts: () => this.storage.scheduleContractsWrite(),
			writeWorkflows: () => this.storage.scheduleWorkflowsWrite(),
			appendEvent: (event) => this.appendEvent(event),
			appendScopedEvent: (event) => this.appendScopedEvent(event),
			appendEvidenceEvent: (bundle, provider, verifier, executionRef, roomId) => this.appendEvidenceEvent(bundle, provider, verifier, executionRef, roomId),
			consumeSideEffectIntent: (id, fp) => this.consumeSideEffectIntent(id, fp),
			completeSideEffectIntent: (id, receipt) => this.completeSideEffectIntent(id, receipt),
			failSideEffectIntent: (id, err) => this.failSideEffectIntent(id, err),
		});
		restoreSideEffectIntentsFromEvents(this.events, this.organization, this.sideEffectIntents, this.now().getTime());
		this.networkOps.restoreFederatedRoomGrants();
		this.relaySyncScheduler?.start();
		void readOrCreateGrantSigningSecret;
	}

	private resolveGrantPublicKey(keyRef: string): KeyLike | undefined {
		if (keyRef === this.grantSigningKeyRef && this.grantSigningPrivateKey) return createPublicKey(this.grantSigningPrivateKey);
		return this.agentCardTrustStore.resolvePublicKey(keyRef, {} as BuddyAgentCard);
	}

	getCollaborationStoragePath(): string { return this.storagePath; }

	private syncRoomMember(scope: RoomScope, identity: BuddyIdentity, role: "member" | "agent"): void {
		if (this.rooms.listMembers(scope).some((member) => member.principalId === identity.id)) return;
		this.persistIfMissing(this.rooms.addMember(scope, { principalId: identity.id, role, joinedAt: this.now().toISOString(), active: true }, this.identity).event);
	}

	private organizationRoomScope(roomId: string): RoomScope {
		const scope = [this.scope, ...this.projectRooms.values()].find((candidate) => candidate.roomId === roomId);
		if (!scope || scope.roomId === this.scope.roomId) throw new Error("organization project room is unavailable");
		const room = this.rooms.get(scope);
		if (!room || room.kind !== "team" || room.organizationId !== this.scope.organizationId) throw new Error("room is outside the organization scope");
		return scope;
	}

	private ensureProjectRoom(projectId: string, mode: "personal" | "organization", roomId = collaborationRoomId(projectId, mode)): RoomScope {
		const key = `${mode}:${projectId}`;
		const existing = this.projectRooms.get(key);
		if (existing) return existing;
		const scope: RoomScope = { ...this.scope, roomId };
		const created = this.rooms.create(scope, localRoom(scope, this.identity, mode === "organization" ? "team" : "personal", `Project ${projectId}`), this.identity);
		this.persistIfMissing(created.event);
		this.restoreRoomMembers(scope);
		this.projectRooms.set(key, scope);
		return scope;
	}

	private restoreRoomMembers(scope: RoomScope): void {
		const latest = new Map<string, { principalId: string; role: "owner" | "member" | "observer" | "agent"; joinedAt: string; active: boolean }>();
		for (const event of this.events) {
			if (event.communityId !== scope.communityId || event.organizationId !== scope.organizationId || event.roomId !== scope.roomId || (event.kind !== "room.member_added" && event.kind !== "room.member_removed")) continue;
			const payload = event.payload as { member?: unknown };
			if (!payload.member || typeof payload.member !== "object") continue;
			const member = payload.member as { principalId?: unknown; role?: unknown; joinedAt?: unknown; active?: unknown };
			if (typeof member.principalId !== "string" || typeof member.joinedAt !== "string") continue;
			if (member.role !== "owner" && member.role !== "member" && member.role !== "observer" && member.role !== "agent") continue;
			latest.set(member.principalId, { principalId: member.principalId, role: member.role, joinedAt: member.joinedAt, active: event.kind === "room.member_removed" ? false : member.active !== false });
		}
		for (const member of latest.values()) {
			if (!member.active || this.rooms.listMembers(scope).some((candidate) => candidate.principalId === member.principalId)) continue;
			this.rooms.addMember(scope, member, this.identity);
		}
	}

	private scopeForTask(input: { projectId?: string; mode: "personal" | "organization"; roomId?: string }): RoomScope {
		if (!input.projectId) {
			if (input.roomId && input.roomId !== this.scope.roomId) throw new Error("task room is outside the local collaboration scope");
			return { ...this.scope };
		}
		const expectedRoomId = collaborationRoomId(input.projectId, input.mode);
		if (input.roomId && input.roomId !== expectedRoomId) throw new Error("project task room does not match its project and mode");
		return this.ensureProjectRoom(input.projectId, input.mode, expectedRoomId);
	}

	private knownRoom(roomId: string | undefined): boolean {
		return roomId === this.scope.roomId || [...this.projectRooms.values()].some((scope) => scope.roomId === roomId);
	}

	private allCollaborationEvents(): BuddyEvent[] {
		return this.events.filter((event) => event.communityId === this.scope.communityId && event.organizationId === this.scope.organizationId && this.knownRoom(event.roomId));
	}

	setCapabilityCards(cards: CollaborationCapabilityProjection[]): void {
		const merged = [...cards, ...this.providerCapabilityCards.filter((providerCard) => !cards.some((card) => card.id === providerCard.id))];
		this.capabilityCards = merged.map((card) => structuredClone(card));
		const provider = this.provider as (CapabilityProvider & { setCapabilities?: (capabilities: BuddyCapability[]) => void }) | null;
		const personalProvider = this.personalProvider as (CapabilityProvider & { setCapabilities?: (capabilities: BuddyCapability[]) => void }) | null;
		const organizationCards = this.capabilityCards.filter((card) => card.visibility === "organization");
		const personalCards = this.capabilityCards.filter((card) => card.visibility === "local");
		if (organizationCards.length > 0) provider?.setCapabilities?.(organizationCards.map((card) => this.workflowOps.capabilityFromCard(card, provider)));
		if (personalCards.length > 0) personalProvider?.setCapabilities?.(personalCards.map((card) => this.workflowOps.capabilityFromCard(card, personalProvider)));
		this.network.setLocalCapabilities(organizationCards.map((card) => this.workflowOps.capabilityFromCard(card, this.provider, this.identity.id)));
	}

	setProviderCapabilityCards(cards: CollaborationCapabilityProjection[]): void {
		this.providerCapabilityCards = cards.map((card) => structuredClone(card));
		this.setCapabilityCards(this.capabilityCards.filter((card) => !this.providerCapabilityCards.some((providerCard) => providerCard.id === card.id)));
	}

	async flush(): Promise<void> {
		const flushable = (this.network as unknown as { directory?: { adapter?: { flush?: () => Promise<void> | void } } }).directory?.adapter;
		if (flushable?.flush) await flushable.flush();
	}

	onUpdate(listener: (update: CollaborationUpdate) => void): () => void {
		this.updateListeners.add(listener);
		return () => this.updateListeners.delete(listener);
	}

	registerNetworkPeer(input: RegisterNetworkPeerInput): void { this.network.registerPeer(input); }
	setNetworkPeerTrust(peerId: string, trust: PeerTrust): void { this.network.setPeerTrust(peerId, trust); }
	agentCardTrustRoots(): NetworkTrustRootProjection[] {
		return this.agentCardTrustStore.records().map(({ keyRef, addedAt, revokedAt }) => ({ keyRef, addedAt, ...(revokedAt ? { revokedAt } : {}) }));
	}
	addAgentCardTrustRoot(publicKeyPem: string): NetworkTrustRootProjection {
		const record = this.agentCardTrustStore.addPublicKeyPem(publicKeyPem.trim());
		this.network.refreshAgentCardStatuses();
		return { keyRef: record.keyRef, addedAt: record.addedAt, ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}) };
	}
	revokeAgentCardTrustRoot(keyRef: string): NetworkTrustRootProjection[] {
		this.agentCardTrustStore.revoke(keyRef.trim());
		this.network.refreshAgentCardStatuses();
		return this.agentCardTrustRoots();
	}
	networkSnapshot(): NetworkSnapshot { return this.network.snapshot(); }
	stopRelaySync(): void { this.relaySyncScheduler?.stop(); }
	collaborationManifest(): BuddyCollaborationManifest { return buildCollaborationManifest(); }

	updateBuddyIdentity(patch: { handle?: string; displayName?: string; organizationId?: string; status?: "idle" | "working" | "offline" }): BuddyIdentity {
		const next: BuddyIdentity = {
			...this.identity,
			...(patch.handle !== undefined ? { handle: patch.handle.trim() || this.identity.handle } : {}),
			...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() || this.identity.displayName } : {}),
			...(patch.organizationId !== undefined ? { organizationId: patch.organizationId.trim() || this.identity.organizationId } : {}),
			...(patch.status !== undefined ? { status: patch.status } : {}),
		};
		if (next.handle === this.identity.handle && next.displayName === this.identity.displayName && next.organizationId === this.identity.organizationId && next.status === this.identity.status) {
			return structuredClone(this.identity);
		}
		this.identity = next;
		const update: CollaborationUpdate = { eventId: crypto.randomUUID(), kind: "identity.updated", updatedAt: this.now().toISOString() };
		for (const listener of this.updateListeners) listener(update);
		return structuredClone(next);
	}

	networkPublishOffer(input: Omit<ServiceOffer, "id">): void { this.network.publishOffer(input); }
	networkProposeService(input: { capabilityId: string; objective: string; dataScopes: string[]; allowedActions?: string[]; artifactTypes: string[]; expiresAt: string }): NetworkMutation<ServiceProposal> { return this.network.proposeService(input); }
	networkNegotiateCapability(input: { offerId: string; proposalId: string; providerId: string }): NetworkMutation<NetworkCapabilityAgreement> { return this.network.negotiateCapability(input); }
	networkRevokeCapabilityAgreement(agreementId: string, reason: string): NetworkMutation<NetworkCapabilityAgreement> { return this.network.revokeCapabilityAgreement(agreementId, reason, this.identity.id); }
	networkSubmitBid(input: Omit<ServiceBid, "id" | "createdAt" | "status">): void { this.network.submitBid(input); }
	registerLocalNetworkEndpoint(endpoint: LocalRelayEndpoint, grant?: FederatedRoomGrant): () => void { return this.networkOps.registerLocalNetworkEndpoint(endpoint, grant); }
	registerRemoteNetworkEndpoint(endpoint: LocalRelayEndpoint, grant?: FederatedRoomGrant): Promise<() => void> { return this.networkOps.registerRemoteNetworkEndpoint(endpoint, grant); }
	registerProviderNetworkEndpoint(provider: CapabilityProvider, endpointIdentity?: BuddyIdentity, grant?: FederatedRoomGrant): () => void {
		return this.registerLocalNetworkEndpoint(this.networkOps.createProviderNetworkEndpoint(provider, endpointIdentity, grant), grant);
	}
	async registerRemoteProviderNetworkEndpoint(provider: CapabilityProvider, endpointIdentity?: BuddyIdentity, grant?: FederatedRoomGrant): Promise<() => void> {
		return await this.registerRemoteNetworkEndpoint(this.networkOps.createProviderNetworkEndpoint(provider, endpointIdentity, grant), grant);
	}
	networkAwardBid(bidId: string): Promise<NetworkDeliveryResult> { return this.networkOps.networkAwardBid(bidId); }
	retryPendingNetworkDeliveries(): Promise<RelayOutboxRetryResult[]> { return this.networkOps.retryPendingNetworkDeliveries(); }

	setOrganizationProvider(provider: CapabilityProvider | null): void {
		this.provider = provider;
		const providerIdentity = (provider as (CapabilityProvider & { identitySnapshot?: () => BuddyIdentity }) | null)?.identitySnapshot?.();
		if (providerIdentity) for (const [key, scope] of this.projectRooms) if (key.startsWith("organization:") && scope.roomId !== this.scope.roomId) this.syncRoomMember(scope, providerIdentity, "agent");
		const configurable = provider as (CapabilityProvider & { setCapabilities?: (capabilities: BuddyCapability[]) => void }) | null;
		const organizationCards = this.capabilityCards.filter((card) => card.visibility === "organization");
		if (organizationCards.length > 0) configurable?.setCapabilities?.(organizationCards.map((card) => this.workflowOps.capabilityFromCard(card, provider)));
		this.network.setLocalCapabilities(organizationCards.map((card) => this.workflowOps.capabilityFromCard(card, provider, this.identity.id)));
	}
	setPersonalProvider(provider: CapabilityProvider | null): void {
		this.personalProvider = provider;
		const providerIdentity = (provider as (CapabilityProvider & { identitySnapshot?: () => BuddyIdentity }) | null)?.identitySnapshot?.();
		if (providerIdentity) for (const [key, scope] of this.projectRooms) if (key.startsWith("personal:")) this.syncRoomMember(scope, providerIdentity, "agent");
		const configurable = provider as (CapabilityProvider & { setCapabilities?: (capabilities: BuddyCapability[]) => void }) | null;
		const personalCards = this.capabilityCards.filter((card) => card.visibility === "local");
		if (personalCards.length > 0) configurable?.setCapabilities?.(personalCards.map((card) => this.workflowOps.capabilityFromCard(card, provider)));
	}
	getOrganizationProvider(): CapabilityProvider | null { return this.provider; }
	isOrganizationApprovalGranted(taskId: string, actions: readonly string[]): boolean { return this.organization.isApprovalGranted(taskId, actions); }
	isOrganizationDelegationAuthorized(input: { granteeId: string; capability: string; dataScopes: string[]; taskId?: string; roomId?: string; now?: string }): { allowed: boolean; reason?: string } { return this.organization.isDelegationAuthorized(input); }

	createSideEffectIntent(input: { capability: string; action: string; summary: string; fingerprint: string; resourceId?: string; roomId?: string; taskId?: string; expiresAt?: string; approvedByUser?: boolean }): SideEffectIntent { return this.sideEffects.create(input); }
	approveSideEffectIntent(intentId: string): SideEffectIntent { return this.sideEffects.approve(intentId); }
	consumeSideEffectIntent(intentId: string, fingerprint: string): SideEffectIntent { return this.sideEffects.consume(intentId, fingerprint); }
	completeSideEffectIntent(intentId: string, receipt?: string): SideEffectIntent { return this.sideEffects.complete(intentId, receipt); }
	failSideEffectIntent(intentId: string, error: string): SideEffectIntent { return this.sideEffects.fail(intentId, error); }
	cancelSideEffectIntent(intentId: string, reason = "Side effect cancelled"): SideEffectIntent { return this.sideEffects.cancel(intentId, reason); }

	recordProviderEvent(event: BuddyEvent): void {
		if (event.communityId !== this.scope.communityId || event.organizationId !== this.scope.organizationId || !this.knownRoom(event.roomId)) {
			throw new Error("provider event is outside the local collaboration scope");
		}
		this.appendEvent(event);
	}
	proposeTask(input: ProposeTaskInput & { mode?: "personal" | "organization"; dataScopes?: string[]; artifactTypes?: string[] }): ProposeTaskResult { return this.workflowOps.proposeTask(input); }
	proposeCollaboration(input: BuddyCollaborationCommand): CollaborationCommandResult { return this.workflowOps.proposeCollaboration(input); }
	executeCollaborationTask(taskId: string): Promise<CollaborationExecutionResult> { return this.workflowOps.executeCollaborationTask(taskId); }
	async executeOrganizationTask(taskId: string): Promise<CollaborationExecutionResult> {
		const contract = this.taskContracts.get(taskId);
		if (!contract || contract.mode !== "organization") throw new Error("organization task contract is unavailable");
		return this.executeCollaborationTask(taskId);
	}
	proposeWorkflow(input: WorkflowProposalInput): WorkflowSnapshot { return this.workflowOps.proposeWorkflow(input); }
	workflowStatus(workflowId: string): WorkflowSnapshot {
		const workflow = this.workflows.get(workflowId);
		if (!workflow) throw new Error("workflow not found");
		return structuredClone(workflow);
	}
	controlWorkflow(input: { workflowId: string; action: WorkflowControlAction; reason?: string }): WorkflowSnapshot { return this.workflowOps.controlWorkflow(input); }
	executeWorkflow(workflowId: string): Promise<WorkflowExecutionResult> { return this.workflowOps.executeWorkflow(workflowId); }

	addOrganizationMember(input: AddOrganizationMemberInput): OrganizationMember {
		return this.organization.addMember(this.identity, { id: input.id.trim(), handle: input.handle.trim(), displayName: input.displayName.trim(), ownerUserId: input.ownerUserId.trim(), organizationId: this.scope.organizationId, trustLevel: "org", status: "idle" }, input.role ?? "member").value;
	}
	removeOrganizationMember(input: { memberId: string }): OrganizationMember {
		const trimmedId = input.memberId.trim();
		if (!trimmedId) throw new Error("memberId is required");
		return this.organization.removeMember(this.identity, trimmedId).value;
	}
	addOrganizationRoomMember(input: OrganizationRoomMemberInput): BuddyRoomMember {
		const scope = this.organizationRoomScope(input.roomId);
		const member = this.organization.listMembers().find((candidate) => candidate.identity.id === input.principalId && candidate.active);
		if (!member) throw new Error("room member must be an active organization member");
		const added = this.rooms.addMember(scope, { principalId: member.identity.id, role: input.role ?? "member", joinedAt: this.now().toISOString(), active: true }, this.identity);
		this.persistIfMissing(added.event);
		return added.value;
	}
	removeOrganizationRoomMember(input: { roomId: string; principalId: string }): BuddyRoomMember {
		const scope = this.organizationRoomScope(input.roomId);
		if (input.principalId === this.identity.id) throw new Error("organization room owner cannot be removed");
		const removed = this.rooms.removeMember(scope, input.principalId, this.identity);
		this.persistIfMissing(removed.event);
		return removed.value;
	}
	grantOrganizationDelegation(input: GrantDelegationInput): DelegationGrant { return this.organization.grantDelegation(this.identity, input).value; }
	issueFederatedRoomGrant(input: IssueFederatedRoomGrantInput): FederatedRoomGrantProjection { return this.networkOps.issueFederatedRoomGrant(input); }
	revokeFederatedRoomGrant(grantId: string): FederatedRoomGrantProjection | Promise<FederatedRoomGrantProjection> { return this.networkOps.revokeFederatedRoomGrant(grantId); }
	federatedRoomGrantSnapshot(): FederatedRoomGrantProjection[] { return [...this.federatedRoomGrants.values()].map((grant) => this.networkOps.projectFederatedRoomGrant(grant)); }
	getFederatedRoomGrantForRelay(grantId: string): FederatedRoomGrant {
		const grant = this.federatedRoomGrants.get(grantId.trim());
		if (!grant) throw new Error("federated room grant not found");
		if (grant.revokedAt || Date.parse(grant.expiresAt) <= this.now().getTime()) throw new Error("federated room grant is inactive");
		return structuredClone(grant);
	}
	revokeOrganizationDelegation(delegationId: string): DelegationGrant { return this.organization.revokeDelegation(this.identity, delegationId).value; }
	requestApproval(input: { taskId: string; actions: string[]; reason: string }): ApprovalRequest { return this.organization.requestApproval(this.identity, input).value; }
	decideApproval(input: { approvalId: string; approved: boolean; reason?: string }): ApprovalRequest {
		const approval = this.organization.decideApproval(this.identity, input.approvalId, input.approved, input.reason).value;
		for (const intent of this.sideEffectIntents.values()) if (intent.approvalId === approval.id && intent.status === "pending") intent.status = input.approved ? "approved" : "rejected";
		return approval;
	}
	controlTask(input: { taskId: string; action: "pause" | "resume" | "revoke" | "takeover" | "revision"; reason?: string }): TaskControlProjection { return this.organization.controlTask(this.identity, input.taskId, input.action, input.reason).value; }
	shareEmailThread(input: SharedEmailThreadInput): SharedEmailThreadResult {
		const channel = input.channelId.trim();
		const accountId = input.accountId.trim();
		const threadId = input.threadId.trim();
		if (!channel || !accountId || !threadId) throw new Error("email share requires accountId, channelId and threadId");
		const event = createEvent({ id: `event-${randomUUID()}`, communityId: this.scope.communityId, organizationId: this.scope.organizationId, roomId: this.scope.roomId, kind: "room.message", actor: this.identity, subject: input.subject?.trim() || `Email thread ${threadId}`, nonce: `email-share:${threadId}:${randomUUID()}`, createdAt: this.now().toISOString(), payload: { channelId: channel, emailAccountId: accountId, emailThreadId: threadId, summary: input.message?.trim() || "Email thread shared" } });
		this.appendEvent(event);
		return { eventId: event.id, channelId: channel, threadId };
	}
	ackInbox(eventId: string): InboxCursor {
		const event = this.events.find((candidate) => candidate.id === eventId && candidate.communityId === this.scope.communityId && candidate.organizationId === this.scope.organizationId && this.knownRoom(candidate.roomId));
		if (!event) throw new Error("inbox event is outside the local collaboration scope");
		const cursor = this.inbox.ack(this.identity.id, eventId);
		this.storage.writeCursor(cursor);
		return cursor;
	}
	snapshot(opts?: SnapshotOptions): SnapshotResponse { return this.workflowOps.snapshot(opts); }
	getSnapshotVersion(): number { return this.workflowOps.getSnapshotVersion(); }

	private appendEvent(event: BuddyEvent): void {
		if (this.events.some((candidate) => candidate.id === event.id || (candidate.actor.id === event.actor.id && candidate.nonce === event.nonce))) return;
		this.storage.enqueueAppend(`${JSON.stringify(event)}\n`);
		this.events.push(structuredClone(event));
		this.organization?.observe(event);
		const update: CollaborationUpdate = { eventId: event.id, kind: event.kind, ...(event.taskId ? { taskId: event.taskId } : {}), ...(event.roomId ? { roomId: event.roomId } : {}), updatedAt: event.createdAt };
		for (const listener of this.updateListeners) listener(update);
	}
	private appendScopedEvent(event: BuddyEvent): void {
		if (!this.knownRoom(event.roomId) || (event.organizationId && event.organizationId !== this.scope.organizationId)) throw new Error("provider event is outside the local collaboration scope");
		const normalized = event.communityId === this.scope.communityId && event.organizationId === this.scope.organizationId ? event : createEvent({ ...event, communityId: this.scope.communityId, organizationId: this.scope.organizationId, roomId: event.roomId ?? this.scope.roomId, payload: event.payload });
		this.appendEvent(normalized);
	}
	private appendEvidenceEvent(bundle: BuddyEvidenceBundle, provider: BuddyIdentity, verifier: BuddyIdentity, executionRef?: BuddyExecutionRef, roomId?: string): void {
		const contract = this.taskContracts.get(bundle.taskId);
		this.appendScopedEvent(createEvent({ id: `evidence-${bundle.taskId}`, communityId: this.scope.communityId, organizationId: this.scope.organizationId, roomId: contract && contract.mode !== "network" ? taskRoomId(contract) : contract?.roomId ?? roomId ?? this.scope.roomId, taskId: bundle.taskId, kind: "task.evidence_verified", actor: verifier, subject: "Buddy delivery verified", nonce: `evidence:${bundle.taskId}`, createdAt: this.now().toISOString(), payload: { providerId: provider.id, verifierId: verifier.id, bundleDigest: bundle.bundleDigest, artifactIds: bundle.artifacts.map((artifact) => artifact.id), evidenceCount: bundle.evidence.length, verification: bundle.verification?.status, ...(executionRef ? { executionRef } : {}) } }));
	}
	listMcpCapabilities(): BuddyCapability[] { return this.capabilityCards.map((card) => this.workflowOps.capabilityFromCard(card, this.personalProvider ?? this.provider, this.identity.id)); }
	invokeMcpCapability(input: { capabilityId: string; args: Record<string, unknown> }): Promise<unknown> { return this.workflowOps.invokeMcpCapability(input); }
	flushPendingIO(): Promise<void> { return this.storage.flushPendingIO(); }
	private persistIfMissing(event: BuddyEvent): void {
		if (!this.events.some((candidate) => candidate.id === event.id || (candidate.kind === event.kind && candidate.roomId === event.roomId && candidate.actor.id === event.actor.id && candidate.nonce === event.nonce))) this.appendEvent(event);
	}
}

const localRelay = new LocalRelay();
export const collaborationRuntime = new CollaborationRuntime({ localRelay });
