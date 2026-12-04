/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
	createEvent,
	type BuddyEvent,
	type BuddyEvidenceBundle,
	type BuddyExecutionRef,
	type BuddyIdentity,
	type BuddyTaskEnvelope,
	type CapabilityProvider,
	type FederatedRoomGrant,
} from "@ninide/collaboration-protocol";
import { OrganizationTaskExecutor, type TaskVerifier } from "@ninide/collaboration-coordinator";
import {
	issueEd25519FederatedRoomGrant,
	issueFederatedRoomGrant,
	issueRelayCapabilityToken,
	OpenNetworkCoordinator,
	RelayOutboxExpiredError,
	type BuddyRelayPort,
	type DurableRelayOutbox,
	type FederatedRoomGrantExpectation,
	type LocalRelayEndpoint,
	type RelayOutboxRetryResult,
} from "@ninide/collaboration-network";
import type { RoomScope } from "@ninide/collaboration-room";
import { randomUUID, type KeyLike } from "node:crypto";
import {
	collaborationRoomId,
	type FederatedRoomGrantProjection,
	type IssueFederatedRoomGrantInput,
	type NetworkDeliveryResult,
	type SideEffectIntent,
	type TaskContract,
} from "./collaborationTypes";

export type CollaborationRelayPort = BuddyRelayPort & {
	hasEndpoint?: (identityId: string, scope: RoomScope) => boolean;
	revokeRoomGrant?: (grantId: string) => void | Promise<void>;
	setRoomGrantVerifier?: (verify: (grant: FederatedRoomGrant, expected: FederatedRoomGrantExpectation) => void) => void;
};

export interface CollaborationNetworkContext {
	scope: RoomScope;
	getIdentity(): BuddyIdentity;
	now(): Date;
	events: BuddyEvent[];
	taskContracts: Map<string, TaskContract>;
	projectRooms: Map<string, RoomScope>;
	federatedRoomGrants: Map<string, FederatedRoomGrant>;
	sideEffectIntents: Map<string, SideEffectIntent>;
	networkDeliveryRuns: Map<string, Promise<void>>;
	network: OpenNetworkCoordinator;
	localRelay?: CollaborationRelayPort;
	relayOutbox?: DurableRelayOutbox;
	grantSigningSecret?: string;
	grantSigningPrivateKey?: KeyLike;
	grantSigningKeyRef?: string;
	relayCapabilitySecret?: string;
	ensureProjectRoom(projectId: string, mode: "personal" | "organization", roomId?: string): RoomScope;
	appendEvent(event: BuddyEvent): void;
	appendScopedEvent(event: BuddyEvent): void;
	appendEvidenceEvent(bundle: BuddyEvidenceBundle, provider: BuddyIdentity, verifier: BuddyIdentity, executionRef?: BuddyExecutionRef, roomId?: string): void;
	consumeSideEffectIntent(intentId: string, fingerprint: string): SideEffectIntent;
	completeSideEffectIntent(intentId: string, receipt?: string): SideEffectIntent;
	failSideEffectIntent(intentId: string, error: string): SideEffectIntent;
}

export class CollaborationNetworkOps {
	constructor(private readonly ctx: CollaborationNetworkContext) { }

	projectFederatedRoomGrant(grant: FederatedRoomGrant): FederatedRoomGrantProjection {
		const status: FederatedRoomGrantProjection["status"] = grant.revokedAt ? "revoked" : Date.parse(grant.expiresAt) <= this.ctx.now().getTime() ? "expired" : "active";
		return {
			grantId: grant.grantId,
			projectId: grant.projectId,
			communityId: grant.communityId,
			...(grant.organizationId ? { organizationId: grant.organizationId } : {}),
			roomId: grant.roomId,
			...(grant.taskId ? { taskId: grant.taskId } : {}),
			...(grant.requesterOrganizationId ? { requesterOrganizationId: grant.requesterOrganizationId } : {}),
			...(grant.providerOrganizationId ? { providerOrganizationId: grant.providerOrganizationId } : {}),
			allowedPrincipals: [...grant.allowedPrincipals],
			allowedCapabilities: [...grant.allowedCapabilities],
			allowedDataScopes: [...grant.allowedDataScopes],
			allowedActions: [...grant.allowedActions],
			allowedOperations: [...grant.allowedOperations],
			issuedAt: grant.issuedAt,
			expiresAt: grant.expiresAt,
			...(grant.revokedAt ? { revokedAt: grant.revokedAt } : {}),
			issuerId: grant.issuerId,
			status,
		};
	}

	restoreFederatedRoomGrants(): void {
		for (const event of this.ctx.events) {
			if (event.kind === "federated.room_grant_issued") {
				const grant = (event.payload as { grant?: unknown }).grant;
				if (grant && typeof grant === "object" && typeof (grant as FederatedRoomGrant).grantId === "string") {
					this.ctx.federatedRoomGrants.set((grant as FederatedRoomGrant).grantId, structuredClone(grant as FederatedRoomGrant));
				}
			}
			if (event.kind === "federated.room_grant_revoked") {
				const payload = event.payload as { grantId?: unknown; revokedAt?: unknown };
				const grant = typeof payload.grantId === "string" ? this.ctx.federatedRoomGrants.get(payload.grantId) : undefined;
				if (grant) grant.revokedAt = typeof payload.revokedAt === "string" ? payload.revokedAt : event.createdAt;
			}
			if (event.kind === "network.authority_revocation_applied") {
				const record = (event.payload as { record?: unknown }).record;
				if (record && typeof record === "object" && (record as { kind?: unknown }).kind === "room-grant" && typeof (record as { identifier?: unknown }).identifier === "string") {
					const grant = this.ctx.federatedRoomGrants.get((record as { identifier: string }).identifier);
					if (grant) {
						grant.revokedAt = typeof (record as { revokedAt?: unknown }).revokedAt === "string" ? (record as { revokedAt: string }).revokedAt : event.createdAt;
						this.ctx.localRelay?.revokeRoomGrant?.(grant.grantId);
					}
				}
			}
		}
	}

	issueFederatedRoomGrant(input: IssueFederatedRoomGrantInput): FederatedRoomGrantProjection {
		if (!this.ctx.grantSigningSecret && !this.ctx.grantSigningPrivateKey) throw new Error("federated room grant signing is unavailable");
		const projectId = input.projectId.trim();
		const roomId = input.roomId.trim();
		const principalId = input.principalId.trim();
		if (!projectId || !roomId || !principalId) throw new Error("federated room grant requires projectId, roomId, and principalId");
		const projectScope = [...this.ctx.projectRooms.values()].find((scope) => scope.roomId === roomId);
		if (!projectScope || roomId === this.ctx.scope.roomId) throw new Error("federated room grant room must be a known project room");
		const expectedRoomIds = [collaborationRoomId(projectId, "personal"), collaborationRoomId(projectId, "organization")];
		if (!expectedRoomIds.includes(roomId)) throw new Error("federated room grant room does not match project");
		const task = input.taskId ? this.ctx.taskContracts.get(input.taskId) : undefined;
		if (input.taskId && (!task || task.projectId !== projectId || task.roomId !== roomId || (task.mode !== "network" && task.mode !== "organization"))) {
			throw new Error("federated room grant task does not match project room");
		}
		const expiresAt = input.expiresAt.trim();
		if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= this.ctx.now().getTime()) throw new Error("federated room grant expiry must be in the future");
		const allowedOperations = [...new Set(input.allowedOperations)];
		if (allowedOperations.length === 0) throw new Error("federated room grant requires an operation");
		if (allowedOperations.includes("task.send") && !input.taskId) throw new Error("task.send grants must be task-bound");
		const identity = this.ctx.getIdentity();
		const unsignedGrant = {
			grantId: `grant-${randomUUID()}`,
			projectId,
			communityId: this.ctx.scope.communityId,
			organizationId: projectScope.organizationId,
			roomId,
			...(input.taskId ? { taskId: input.taskId } : {}),
			requesterOrganizationId: this.ctx.scope.organizationId,
			...(input.providerOrganizationId?.trim() ? { providerOrganizationId: input.providerOrganizationId.trim() } : {}),
			allowedPrincipals: [...new Set([identity.id, principalId])],
			allowedCapabilities: [...new Set(input.allowedCapabilities.map((value) => value.trim()).filter(Boolean))],
			allowedDataScopes: [...new Set(input.allowedDataScopes.map((value) => value.trim()).filter(Boolean))],
			allowedActions: [...new Set(input.allowedActions.map((value) => value.trim()).filter(Boolean))],
			allowedOperations,
			issuedAt: this.ctx.now().toISOString(),
			expiresAt,
			issuerId: identity.id,
		};
		const grant = this.ctx.grantSigningPrivateKey
			? issueEd25519FederatedRoomGrant(unsignedGrant, this.ctx.grantSigningPrivateKey, this.ctx.grantSigningKeyRef)
			: issueFederatedRoomGrant(unsignedGrant, this.ctx.grantSigningSecret!);
		this.ctx.federatedRoomGrants.set(grant.grantId, grant);
		this.ctx.appendEvent(createEvent({
			id: `federated-grant-issued-${grant.grantId}`,
			communityId: this.ctx.scope.communityId,
			organizationId: this.ctx.scope.organizationId,
			roomId,
			kind: "federated.room_grant_issued",
			actor: identity,
			subject: grant.grantId,
			nonce: `federated-grant:issued:${grant.grantId}`,
			createdAt: grant.issuedAt,
			payload: { grant },
		}));
		return this.projectFederatedRoomGrant(grant);
	}

	revokeFederatedRoomGrant(grantId: string): FederatedRoomGrantProjection | Promise<FederatedRoomGrantProjection> {
		const grant = this.ctx.federatedRoomGrants.get(grantId.trim());
		if (!grant) throw new Error("federated room grant not found");
		if (!grant.revokedAt) {
			grant.revokedAt = this.ctx.now().toISOString();
			this.ctx.appendEvent(createEvent({
				id: `federated-grant-revoked-${grant.grantId}`,
				communityId: this.ctx.scope.communityId,
				organizationId: this.ctx.scope.organizationId,
				roomId: grant.roomId,
				kind: "federated.room_grant_revoked",
				actor: this.ctx.getIdentity(),
				subject: grant.grantId,
				nonce: `federated-grant:revoked:${grant.grantId}`,
				createdAt: grant.revokedAt,
				payload: { grantId: grant.grantId, revokedAt: grant.revokedAt },
			}));
			const remoteRevocation = this.ctx.localRelay?.revokeRoomGrant?.(grant.grantId);
			if (remoteRevocation instanceof Promise) return remoteRevocation.then(() => this.projectFederatedRoomGrant(grant));
		}
		return this.projectFederatedRoomGrant(grant);
	}

	private validateEndpointScope(endpoint: LocalRelayEndpoint, grant?: FederatedRoomGrant): void {
		if (endpoint.scope.communityId !== this.ctx.scope.communityId || endpoint.scope.organizationId !== this.ctx.scope.organizationId) {
			throw new Error("network endpoint is outside the local collaboration scope");
		}
		if (endpoint.scope.roomId !== this.ctx.scope.roomId) {
			if (!grant || grant.roomId !== endpoint.scope.roomId || grant.projectId.trim() === "") {
				throw new Error("project network endpoint requires a matching room grant");
			}
			this.ctx.ensureProjectRoom(grant.projectId, "organization", grant.roomId);
		}
	}

	registerLocalNetworkEndpoint(endpoint: LocalRelayEndpoint, grant?: FederatedRoomGrant): () => void {
		if (!this.ctx.localRelay) throw new Error("local network relay is unavailable");
		this.validateEndpointScope(endpoint, grant);
		const registration = this.ctx.localRelay.registerEndpoint(endpoint, grant);
		if (typeof registration !== "function") throw new Error("remote relay endpoint registration requires async registration");
		return registration;
	}

	async registerRemoteNetworkEndpoint(endpoint: LocalRelayEndpoint, grant?: FederatedRoomGrant): Promise<() => void> {
		if (!this.ctx.localRelay) throw new Error("network relay is unavailable");
		this.validateEndpointScope(endpoint, grant);
		return await this.ctx.localRelay.registerEndpoint(endpoint, grant);
	}

	createProviderNetworkEndpoint(provider: CapabilityProvider, endpointIdentity?: BuddyIdentity, grant?: FederatedRoomGrant): LocalRelayEndpoint {
		const providerIdentity = (provider as CapabilityProvider & { identitySnapshot?: () => BuddyIdentity }).identitySnapshot?.();
		if (!providerIdentity) throw new Error("network provider identity is unavailable");
		const identity = endpointIdentity ? structuredClone(endpointIdentity) : providerIdentity;
		const endpointProvider: CapabilityProvider = endpointIdentity && endpointIdentity.id !== providerIdentity.id
			? {
				list: async (scope) => (await provider.list(scope)).map((capability) => ({ ...capability, providerId: providerIdentity.id })),
				invoke: async (input) => {
					const capabilities = await provider.list(this.ctx.scope);
					const original = capabilities.find((capability) => capability.id === input.capability.id);
					if (!original) throw new Error("aliased network capability is unavailable in the provider");
					return provider.invoke({ ...input, capability: original });
				},
			}
			: provider;
		return {
			identity,
			scope: { ...this.ctx.scope, ...(grant ? { roomId: grant.roomId } : {}) },
			accept: async (envelope) => {
				await this.executeNetworkEnvelope(envelope, providerIdentity, endpointProvider, grant?.roomId, grant);
			},
		};
	}

	private async executeNetworkEnvelope(envelope: BuddyTaskEnvelope, providerIdentity: BuddyIdentity, provider: CapabilityProvider, roomId = this.ctx.scope.roomId, grant?: FederatedRoomGrant): Promise<void> {
		if (this.ctx.events.some((event) => event.kind === "task.evidence_verified" && event.taskId === envelope.taskId)) return;
		if (this.ctx.networkDeliveryRuns.has(envelope.messageId)) return this.ctx.networkDeliveryRuns.get(envelope.messageId);
		const identity = this.ctx.getIdentity();
		const run = (async () => {
			const verifierIdentity: BuddyIdentity = {
				id: `${providerIdentity.id}-network-verifier`,
				handle: `${providerIdentity.handle}-network-verifier`,
				displayName: "Network Verifier Buddy",
				ownerUserId: identity.ownerUserId,
				organizationId: this.ctx.scope.organizationId,
				trustLevel: "org",
				status: "idle",
			};
			const verifier: TaskVerifier = {
				id: verifierIdentity.id,
				identity: verifierIdentity,
				verify: async (bundle) => ({ accepted: bundle.artifacts.length > 0 && bundle.evidence.length > 0 }),
			};
			const result = await new OrganizationTaskExecutor({
				scope: { ...this.ctx.scope, roomId },
				now: () => this.ctx.now().toISOString(),
				emit: (event) => this.ctx.appendScopedEvent(event),
			}).execute({
				envelope,
				scope: { ...this.ctx.scope, roomId },
				providerId: providerIdentity.id,
				providerIdentity: { ...providerIdentity, status: "working" },
				provider,
				verifier,
				requester: envelope.sender,
				...(grant ? { crossOrgGrant: grant } : {}),
				sideEffectIntentAuthorized: Boolean(envelope.sideEffectIntentId),
				...(envelope.sideEffectIntentId ? { sideEffectIntentRequired: true } : {}),
			});
			if (result.bundle) this.ctx.appendEvidenceEvent(result.bundle, providerIdentity, verifierIdentity, result.executionRef ?? envelope.executionRef, roomId);
			if (result.status !== "accepted") throw new Error(`network task ${result.status}`);
		})().finally(() => this.ctx.networkDeliveryRuns.delete(envelope.messageId));
		this.ctx.networkDeliveryRuns.set(envelope.messageId, run);
		return run;
	}

	async networkAwardBid(bidId: string): Promise<NetworkDeliveryResult> {
		const awarded = this.ctx.network.getAwardedBid(bidId) ?? this.ctx.network.awardBid(bidId).value;
		const contract = this.ctx.taskContracts.get(awarded.proposal.id);
		const existing = this.ctx.network.snapshot().deliveries.find((delivery) => delivery.bidId === bidId);
		const record = (status: NetworkDeliveryResult["status"], reason?: string): NetworkDeliveryResult => {
			if (existing?.status !== status || existing.reason !== reason) {
				this.ctx.network.recordDelivery({ bidId: awarded.bid.id, proposalId: awarded.proposal.id, providerId: awarded.bid.providerId, status, ...(reason ? { reason } : {}) });
			}
			return { awardStatus: "awarded", status, proposalId: awarded.proposal.id, bidId: awarded.bid.id, providerId: awarded.bid.providerId, ...(reason ? { reason } : {}) };
		};
		const pending = (reason: string): NetworkDeliveryResult => record("pending_delivery", reason);
		if (existing?.status === "delivered") {
			if (contract?.sideEffectIntentId) {
				const intent = this.ctx.sideEffectIntents.get(contract.sideEffectIntentId);
				if (intent?.status === "approved") this.ctx.consumeSideEffectIntent(intent.intentId, intent.fingerprint);
				if (intent?.status === "consumed") this.ctx.completeSideEffectIntent(intent.intentId, `relay:${awarded.proposal.id}`);
			}
			return record("delivered");
		}
		if (!contract || contract.mode !== "network") return pending("network task contract is unavailable");
		const peer = this.ctx.network.snapshot().peers.find((candidate) => candidate.identity.id === awarded.bid.providerId);
		if (!peer || !["known", "trusted"].includes(peer.trust)) return pending("provider trust is not active");
		const capability = peer.capabilities.find((candidate) => candidate.id === awarded.proposal.capabilityId);
		if (!capability) return pending("provider capability is unavailable");
		if (!this.ctx.localRelay) return pending("local network relay is unavailable");
		const identity = this.ctx.getIdentity();
		const scope = { ...this.ctx.scope, ...(contract.projectId && contract.roomId ? { roomId: contract.roomId } : {}), taskId: awarded.proposal.id };
		const grant = contract.projectId && contract.roomId
			? [...this.ctx.federatedRoomGrants.values()].find((candidate) => candidate.projectId === contract.projectId && candidate.roomId === contract.roomId && candidate.taskId === awarded.proposal.id && candidate.allowedPrincipals.includes(identity.id) && candidate.allowedPrincipals.includes(peer.identity.id) && candidate.allowedCapabilities.includes(capability.id) && candidate.allowedOperations.includes("task.send"))
			: undefined;
		if (contract.projectId && contract.roomId && !grant) return pending("federated room grant is unavailable");
		const envelope: BuddyTaskEnvelope = {
			protocol: "buddy/1.0",
			messageType: "task.propose",
			messageId: `network-message-${awarded.proposal.id}`,
			traceId: `network-trace-${awarded.proposal.id}`,
			taskId: awarded.proposal.id,
			nonce: `network:${awarded.proposal.id}:award`,
			sender: identity,
			recipient: peer.identity,
			roomRef: scope.roomId,
			createdAt: contract.createdAt,
			expiresAt: contract.expiresAt,
			objective: contract.objective,
			capability: capability.id,
			input: { contextRefs: [] },
			output: { schema: {}, acceptanceTests: capability.acceptanceTests, artifactTypes: contract.artifactTypes },
			policy: { dataScopes: awarded.bid.acceptedDataScopes, allowedActions: capability.allowedActions, forbiddenActions: capability.forbiddenActions, approval: capability.requiredApproval, allowDelegation: capability.allowDelegation, maxDelegationDepth: capability.maxDelegationDepth, retention: "task", expiresAt: contract.expiresAt },
			delivery: { acceptedArtifactTypes: contract.artifactTypes, retention: "task", redactionRequired: true },
			...(contract.sideEffectIntentId ? { sideEffectIntentId: contract.sideEffectIntentId, sideEffectFingerprint: contract.sideEffectFingerprint } : {}),
			executionRef: { ...contract.executionRef, taskId: awarded.proposal.id, memberId: awarded.bid.providerId },
		};
		const requiresSideEffectIntent = capability.requiredApproval !== "never" || capability.allowedActions.some((action) => action.startsWith("external:"));
		if (requiresSideEffectIntent && !contract.sideEffectIntentId) return pending("network external action requires an approved side-effect intent");
		if (contract.sideEffectIntentId) {
			const intent = this.ctx.sideEffectIntents.get(contract.sideEffectIntentId);
			if (!intent || intent.taskId !== awarded.proposal.id || intent.fingerprint !== contract.sideEffectFingerprint || !["approved", "consumed"].includes(intent.status)) {
				return pending("network side-effect intent is not approved or task-bound");
			}
			if (intent.status === "approved") this.ctx.consumeSideEffectIntent(intent.intentId, intent.fingerprint);
		}
		if (this.ctx.relayCapabilitySecret) {
			envelope.capabilityToken = issueRelayCapabilityToken({
				jti: `capability-${awarded.proposal.id}`,
				subject: identity.id,
				communityId: scope.communityId,
				organizationId: scope.organizationId,
				roomId: scope.roomId,
				taskId: awarded.proposal.id,
				capability: capability.id,
				dataScopes: awarded.bid.acceptedDataScopes,
				allowedActions: capability.allowedActions,
				issuedAt: this.ctx.now().toISOString(),
				expiresAt: contract.expiresAt,
			}, this.ctx.relayCapabilitySecret);
		}
		try {
			if (!this.ctx.relayOutbox) return pending("relay outbox is unavailable");
			await this.ctx.relayOutbox.send(envelope, scope, grant);
			if (contract.sideEffectIntentId) this.ctx.completeSideEffectIntent(contract.sideEffectIntentId, `relay:${awarded.proposal.id}`);
			return record("delivered");
		} catch (error) {
			if (contract.sideEffectIntentId && error instanceof RelayOutboxExpiredError) {
				try { this.ctx.failSideEffectIntent(contract.sideEffectIntentId, error instanceof Error ? error.message : String(error)); } catch { }
			}
			if (error instanceof RelayOutboxExpiredError) return record("failed", error.message);
			return pending(error instanceof Error ? error.message : "provider endpoint is unavailable");
		}
	}

	async retryPendingNetworkDeliveries(): Promise<RelayOutboxRetryResult[]> {
		if (!this.ctx.relayOutbox) return [];
		const results = await this.ctx.relayOutbox.retryPending();
		for (const result of results) {
			const delivery = this.ctx.network.snapshot().deliveries.find((candidate) => candidate.proposalId === result.messageId.replace(/^network-message-/u, ""));
			if (!delivery) continue;
			this.ctx.network.recordDelivery({
				bidId: delivery.bidId,
				proposalId: delivery.proposalId,
				providerId: delivery.providerId,
				status: result.status === "delivered" ? "delivered" : result.status === "expired" ? "failed" : "pending_delivery",
				...(result.lastError ? { reason: result.lastError } : {}),
			});
			const taskId = result.messageId.replace(/^network-message-/u, "");
			const contract = this.ctx.taskContracts.get(taskId);
			if (contract?.sideEffectIntentId) {
				const intent = this.ctx.sideEffectIntents.get(contract.sideEffectIntentId);
				if (result.status === "delivered") {
					if (intent?.status === "approved") this.ctx.consumeSideEffectIntent(intent.intentId, intent.fingerprint);
					if (intent?.status === "consumed") this.ctx.completeSideEffectIntent(intent.intentId, `relay:${taskId}`);
				} else if (result.status === "expired") {
					if (intent?.status === "consumed") this.ctx.failSideEffectIntent(intent.intentId, result.lastError ?? "network delivery failed");
				}
			}
		}
		return results;
	}
}
