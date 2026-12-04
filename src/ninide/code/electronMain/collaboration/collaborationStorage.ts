/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BuddyEvent } from "@ninide/collaboration-protocol";
import type { InboxCursor } from "@ninide/collaboration-inbox";
import { createPrivateKey, generateKeyPairSync, randomBytes, type KeyLike } from "node:crypto";
import { appendFile, mkdir, rename, writeFile } from "node:fs/promises";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
	executionRefFor,
	normalizeAgentRef,
	normalizeContextRefs,
	type TaskContract,
	type WorkflowSnapshot,
} from "./collaborationTypes";

const APPEND_FLUSH_MS = 16;
const APPEND_FLUSH_MAX = 64;
const FULL_REWRITE_DEBOUNCE_MS = 200;

export function readWorkflowsFile(path: string): Map<string, WorkflowSnapshot> {
	try {
		const value = JSON.parse(readFileSync(path, "utf8")) as Record<string, WorkflowSnapshot>;
		return new Map(Object.entries(value).filter(([, workflow]) => workflow && typeof workflow.workflowId === "string"));
	} catch {
		return new Map();
	}
}

export function readTaskContractsFile(path: string): Map<string, TaskContract> {
	try {
		const value = JSON.parse(readFileSync(path, "utf8")) as Record<string, TaskContract>;
		return new Map(
			Object.entries(value)
				.filter(([, contract]) => contract && typeof contract.taskId === "string")
				.map(([taskId, contract]) => [
					taskId,
					contract.mode === "network"
						? { ...contract, dataScopes: [...contract.dataScopes], artifactTypes: [...contract.artifactTypes], ...(contract.agentRef ? { agentRef: normalizeAgentRef(contract.agentRef) } : {}), executionRef: contract.executionRef ?? executionRefFor(taskId) }
						: { ...contract, contextRefs: normalizeContextRefs(contract.contextRefs), ...(contract.agentRef ? { agentRef: normalizeAgentRef(contract.agentRef) } : {}), executionRef: contract.executionRef ?? executionRefFor(taskId) },
				]),
		);
	} catch {
		return new Map();
	}
}

export function readEventsFile(storagePath: string): BuddyEvent[] {
	try {
		return readFileSync(storagePath, "utf8")
			.split(/\r?\n/u)
			.filter(Boolean)
			.flatMap((line) => {
				try {
					const value = JSON.parse(line) as BuddyEvent;
					return value && typeof value.id === "string" && typeof value.kind === "string" && typeof value.communityId === "string" ? [value] : [];
				} catch {
					return [];
				}
			});
	} catch {
		return [];
	}
}

export function readOrCreateGrantSigningSecret(storagePath: string): string {
	const secretPath = `${storagePath}.federated-grant-secret`;
	try {
		const existing = readFileSync(secretPath, "utf8").trim();
		if (existing.length >= 32) return existing;
	} catch { }
	mkdirSync(dirname(secretPath), { recursive: true });
	const secret = randomBytes(32).toString("base64url");
	writeFileSync(secretPath, `${secret}\n`, { encoding: "utf8", mode: 0o600 });
	try { chmodSync(secretPath, 0o600); } catch { }
	return secret;
}

export function readOrCreateGrantSigningPrivateKey(storagePath: string): KeyLike {
	const keyPath = `${storagePath}.federated-grant-private-key.pem`;
	try {
		const existing = readFileSync(keyPath, "utf8").trim();
		if (existing) return createPrivateKey(existing);
	} catch { }
	const { privateKey } = generateKeyPairSync("ed25519");
	const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
	mkdirSync(dirname(keyPath), { recursive: true });
	writeFileSync(keyPath, `${pem}\n`, { encoding: "utf8", mode: 0o600 });
	try { chmodSync(keyPath, 0o600); } catch { }
	return privateKey;
}

export class CollaborationStorage {
	private appendQueue: string[] = [];
	private appendFlushTimer: ReturnType<typeof setTimeout> | null = null;
	private appendWriteInFlight: Promise<void> = Promise.resolve();
	private contractsDirtyTimer: ReturnType<typeof setTimeout> | null = null;
	private workflowsDirtyTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		private readonly storagePath: string,
		private readonly cursorPath: string,
		private readonly contractsPath: string,
		private readonly workflowsPath: string,
		private readonly taskContracts: Map<string, TaskContract>,
		private readonly workflows: Map<string, WorkflowSnapshot>,
		private readonly identityId: string,
	) { }

	enqueueAppend(line: string): void {
		this.appendQueue.push(line);
		if (this.appendQueue.length >= APPEND_FLUSH_MAX) {
			void this.flushAppendQueue();
			return;
		}
		if (this.appendFlushTimer) return;
		this.appendFlushTimer = setTimeout(() => {
			this.appendFlushTimer = null;
			void this.flushAppendQueue();
		}, APPEND_FLUSH_MS);
		this.appendFlushTimer.unref?.();
	}

	async flushAppendQueue(): Promise<void> {
		const run = async () => {
			if (this.appendQueue.length === 0) return;
			const drain = this.appendQueue;
			this.appendQueue = [];
			const payload = drain.join("");
			await mkdir(dirname(this.storagePath), { recursive: true });
			await appendFile(this.storagePath, payload, "utf8");
		};
		this.appendWriteInFlight = this.appendWriteInFlight.then(run, run);
		try {
			await this.appendWriteInFlight;
		} catch (error) {
			console.error("[collaboration-runtime] append flush failed", error);
		}
	}

	scheduleContractsWrite(): void {
		if (this.contractsDirtyTimer) return;
		this.contractsDirtyTimer = setTimeout(() => {
			this.contractsDirtyTimer = null;
			void this.persistContractsNow();
		}, FULL_REWRITE_DEBOUNCE_MS);
		this.contractsDirtyTimer.unref?.();
	}

	scheduleWorkflowsWrite(): void {
		if (this.workflowsDirtyTimer) return;
		this.workflowsDirtyTimer = setTimeout(() => {
			this.workflowsDirtyTimer = null;
			void this.persistWorkflowsNow();
		}, FULL_REWRITE_DEBOUNCE_MS);
		this.workflowsDirtyTimer.unref?.();
	}

	private async persistJsonAtomically(path: string, data: unknown): Promise<void> {
		const snapshot = `${JSON.stringify(data)}\n`;
		await mkdir(dirname(path), { recursive: true });
		const temporaryPath = `${path}.tmp`;
		await writeFile(temporaryPath, snapshot, "utf8");
		await rename(temporaryPath, path);
	}

	private persistContractsNow(): Promise<void> {
		return this.persistJsonAtomically(this.contractsPath, Object.fromEntries(this.taskContracts));
	}

	private persistWorkflowsNow(): Promise<void> {
		return this.persistJsonAtomically(this.workflowsPath, Object.fromEntries(this.workflows));
	}

	async flushPendingIO(): Promise<void> {
		if (this.appendFlushTimer) {
			clearTimeout(this.appendFlushTimer);
			this.appendFlushTimer = null;
		}
		if (this.contractsDirtyTimer) {
			clearTimeout(this.contractsDirtyTimer);
			this.contractsDirtyTimer = null;
			await this.persistContractsNow();
		}
		if (this.workflowsDirtyTimer) {
			clearTimeout(this.workflowsDirtyTimer);
			this.workflowsDirtyTimer = null;
			await this.persistWorkflowsNow();
		}
		await this.flushAppendQueue();
	}

	readCursor(): InboxCursor | undefined {
		try {
			const value = JSON.parse(readFileSync(this.cursorPath, "utf8")) as InboxCursor;
			if (value.principalId !== this.identityId || !Array.isArray(value.acknowledgedEventIds)) return undefined;
			return {
				principalId: value.principalId,
				lastReadEventId: value.lastReadEventId,
				acknowledgedEventIds: value.acknowledgedEventIds.filter((id): id is string => typeof id === "string"),
			};
		} catch {
			return undefined;
		}
	}

	writeCursor(cursor: InboxCursor): void {
		mkdirSync(dirname(this.cursorPath), { recursive: true });
		const temporaryPath = `${this.cursorPath}.tmp`;
		writeFileSync(temporaryPath, `${JSON.stringify(cursor)}\n`, "utf8");
		renameSync(temporaryPath, this.cursorPath);
	}
}
