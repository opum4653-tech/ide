/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createEvent, type BuddyEvent, type BuddyIdentity } from "@ninide/collaboration-protocol";
import type { ApprovalRequest, OrganizationCoordinator } from "@ninide/collaboration-coordinator";
import type { RoomScope } from "@ninide/collaboration-room";
import { randomUUID } from "node:crypto";
import type { ProposeTaskInput, ProposeTaskResult, SideEffectIntent, TaskContract } from "./collaborationTypes";

export interface SideEffectContext {
	scope: RoomScope;
	getIdentity(): BuddyIdentity;
	now(): Date;
	events: BuddyEvent[];
	taskContracts: Map<string, TaskContract>;
	organization: OrganizationCoordinator;
	sideEffectIntents: Map<string, SideEffectIntent>;
	knownRoom(roomId: string | undefined): boolean;
	proposeTask(input: ProposeTaskInput): ProposeTaskResult;
	requestApproval(input: { taskId: string; actions: string[]; reason: string }): ApprovalRequest;
	decideApproval(input: { approvalId: string; approved: boolean; reason?: string }): ApprovalRequest;
	writeTaskContracts(): void;
	appendScopedEvent(event: BuddyEvent): void;
}

export function restoreSideEffectIntentsFromEvents(
	events: readonly BuddyEvent[],
	organization: OrganizationCoordinator,
	sideEffectIntents: Map<string, SideEffectIntent>,
	nowMs: number,
): void {
	for (const event of events) {
		if (!event.kind.startsWith("side_effect.intent_")) continue;
		const payload = event.payload as Record<string, unknown>;
		const intentId = typeof payload.intentId === "string" ? payload.intentId : undefined;
		if (!intentId) continue;
		if (event.kind === "side_effect.intent_created") {
			const taskId = typeof event.taskId === "string" ? event.taskId : undefined;
			const approvalId = typeof payload.approvalId === "string" ? payload.approvalId : undefined;
			const capability = typeof payload.capability === "string" ? payload.capability : undefined;
			const action = typeof payload.action === "string" ? payload.action : undefined;
			const fingerprint = typeof payload.fingerprint === "string" ? payload.fingerprint : undefined;
			const summary = typeof payload.summary === "string" ? payload.summary : undefined;
			const expiresAt = typeof payload.expiresAt === "string" ? payload.expiresAt : undefined;
			const roomId = typeof event.roomId === "string" ? event.roomId : undefined;
			if (!taskId || !approvalId || !roomId || !capability || !action || !fingerprint || !summary || !expiresAt) continue;
			sideEffectIntents.set(intentId, {
				intentId,
				taskId,
				approvalId,
				roomId,
				capability,
				action,
				...(typeof payload.resourceId === "string" ? { resourceId: payload.resourceId } : {}),
				fingerprint,
				summary,
				createdAt: event.createdAt,
				expiresAt,
				status: "pending",
			});
			continue;
		}
		const intent = sideEffectIntents.get(intentId);
		if (!intent) continue;
		if (event.kind === "side_effect.intent_consumed") { intent.status = "consumed"; intent.consumedAt = event.createdAt; }
		if (event.kind === "side_effect.intent_completed") { intent.status = "completed"; intent.completedAt = event.createdAt; }
		if (event.kind === "side_effect.intent_failed") { intent.status = "failed"; intent.error = typeof payload.error === "string" ? payload.error : undefined; }
		if (event.kind === "side_effect.intent_cancelled") { intent.status = "cancelled"; intent.error = typeof payload.reason === "string" ? payload.reason : undefined; }
	}
	for (const intent of sideEffectIntents.values()) {
		if (intent.status === "pending") {
			const approval = organization.listApprovals().find((item) => item.id === intent.approvalId);
			if (approval?.status === "approved") intent.status = "approved";
			if (approval?.status === "rejected") intent.status = "rejected";
		}
		if (intent.status === "pending" && Date.parse(intent.expiresAt) <= nowMs) intent.status = "expired";
	}
}

export class CollaborationSideEffects {
	constructor(private readonly ctx: SideEffectContext) { }

	private require(intentId: string): SideEffectIntent {
		const intent = this.ctx.sideEffectIntents.get(intentId);
		if (!intent) throw new Error("side-effect intent not found");
		return intent;
	}

	private emitIntentEvent(intent: SideEffectIntent, kind: BuddyEvent["kind"], suffix: string, payload: Record<string, unknown>): void {
		this.ctx.appendScopedEvent(createEvent({
			id: `side-effect-intent-${intent.intentId}-${suffix}`,
			communityId: this.ctx.scope.communityId,
			organizationId: this.ctx.scope.organizationId,
			roomId: intent.roomId,
			taskId: intent.taskId,
			kind,
			actor: this.ctx.getIdentity(),
			subject: intent.summary,
			nonce: `side-effect:${intent.intentId}:${suffix}`,
			createdAt: this.ctx.now().toISOString(),
			payload,
		}));
	}

	create(input: { capability: string; action: string; summary: string; fingerprint: string; resourceId?: string; roomId?: string; taskId?: string; expiresAt?: string; approvedByUser?: boolean }): SideEffectIntent {
		const capability = input.capability.trim();
		const action = input.action.trim();
		const summary = input.summary.trim().slice(0, 240);
		const fingerprint = input.fingerprint.trim();
		if (!capability || !action || !summary || !fingerprint) throw new Error("side-effect intent requires capability, action, summary and fingerprint");
		const existingTask = input.taskId ? this.ctx.taskContracts.get(input.taskId) : undefined;
		if (input.taskId && !existingTask) throw new Error("side-effect intent task is unavailable");
		const roomId = input.roomId ?? existingTask?.roomId ?? this.ctx.scope.roomId;
		if (!this.ctx.knownRoom(roomId)) throw new Error("side-effect intent room is outside the local collaboration scope");
		const expiresAt = input.expiresAt ?? new Date(this.ctx.now().getTime() + 10 * 60_000).toISOString();
		if (!Number.isFinite(Date.parse(expiresAt)) || Date.parse(expiresAt) <= this.ctx.now().getTime()) throw new Error("side-effect intent expiry is invalid");
		const taskId = input.taskId ?? this.ctx.proposeTask({ title: summary, objective: summary, capability, roomId, contextRefs: [`room:${roomId}`] }).taskId;
		const task = this.ctx.taskContracts.get(taskId);
		if (task && task.roomId !== roomId) throw new Error("side-effect intent room does not match task");
		const approval = this.ctx.requestApproval({ taskId, actions: [action], reason: summary });
		if (input.approvedByUser === true) this.ctx.decideApproval({ approvalId: approval.id, approved: true, reason: "User approved side-effect execution" });
		const intent: SideEffectIntent = {
			intentId: `intent-${randomUUID()}`,
			taskId,
			approvalId: approval.id,
			roomId,
			capability,
			action,
			...(input.resourceId?.trim() ? { resourceId: input.resourceId.trim() } : {}),
			fingerprint,
			summary,
			createdAt: this.ctx.now().toISOString(),
			expiresAt,
			status: input.approvedByUser === true ? "approved" : "pending",
		};
		if (task) {
			task.sideEffectIntentId = intent.intentId;
			task.sideEffectFingerprint = fingerprint;
			this.ctx.writeTaskContracts();
		}
		this.ctx.sideEffectIntents.set(intent.intentId, intent);
		this.ctx.appendScopedEvent(createEvent({
			id: `side-effect-intent-${intent.intentId}-created`,
			communityId: this.ctx.scope.communityId,
			organizationId: this.ctx.scope.organizationId,
			roomId,
			taskId: intent.taskId,
			kind: "side_effect.intent_created",
			actor: this.ctx.getIdentity(),
			subject: summary,
			nonce: `side-effect:${intent.intentId}:created`,
			createdAt: intent.createdAt,
			payload: { intentId: intent.intentId, approvalId: intent.approvalId, capability, action, resourceId: intent.resourceId, fingerprint, summary, expiresAt },
		}));
		return structuredClone(intent);
	}

	approve(intentId: string): SideEffectIntent {
		const intent = this.require(intentId);
		if (intent.status !== "pending") throw new Error(`side-effect intent cannot be approved from ${intent.status}`);
		const approval = this.ctx.organization.listApprovals().find((item) => item.id === intent.approvalId);
		if (!approval || approval.status !== "approved") throw new Error("side-effect intent approval is not granted");
		intent.status = "approved";
		return structuredClone(intent);
	}

	consume(intentId: string, fingerprint: string): SideEffectIntent {
		const intent = this.require(intentId);
		if (intent.fingerprint !== fingerprint) throw new Error("side-effect intent fingerprint mismatch");
		if (Date.parse(intent.expiresAt) <= this.ctx.now().getTime()) { intent.status = "expired"; throw new Error("side-effect intent expired"); }
		if (intent.status === "pending") this.approve(intentId);
		if (intent.status !== "approved" || !this.ctx.organization.isApprovalGranted(intent.taskId, [intent.action])) throw new Error("side-effect intent approval is not granted");
		const consumedAt = this.ctx.now().toISOString();
		this.emitIntentEvent(intent, "side_effect.intent_consumed", "consumed", { intentId, fingerprint });
		intent.status = "consumed";
		intent.consumedAt = consumedAt;
		return structuredClone(intent);
	}

	complete(intentId: string, receipt?: string): SideEffectIntent {
		const intent = this.require(intentId);
		if (intent.status !== "consumed") throw new Error(`side-effect intent cannot complete from ${intent.status}`);
		const completedAt = this.ctx.now().toISOString();
		this.emitIntentEvent(intent, "side_effect.intent_completed", "completed", { intentId, receipt });
		intent.status = "completed";
		intent.completedAt = completedAt;
		return structuredClone(intent);
	}

	fail(intentId: string, error: string): SideEffectIntent {
		const intent = this.require(intentId);
		if (intent.status !== "consumed") throw new Error(`side-effect intent cannot fail from ${intent.status}`);
		const failedAt = this.ctx.now().toISOString();
		const safeError = error.slice(0, 240);
		this.emitIntentEvent(intent, "side_effect.intent_failed", "failed", { intentId, error: safeError });
		intent.status = "failed";
		intent.error = safeError;
		return structuredClone(intent);
	}

	cancel(intentId: string, reason = "Side effect cancelled"): SideEffectIntent {
		const intent = this.require(intentId);
		if (["consumed", "completed", "failed"].includes(intent.status)) throw new Error(`side-effect intent cannot cancel from ${intent.status}`);
		this.emitIntentEvent(intent, "side_effect.intent_cancelled", "cancelled", { intentId, reason: reason.slice(0, 240) });
		intent.status = "cancelled";
		intent.error = reason.slice(0, 240);
		return structuredClone(intent);
	}
}
