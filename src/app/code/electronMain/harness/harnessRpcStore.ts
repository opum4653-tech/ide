/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@app/storage";
import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import lockfile from "proper-lockfile";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { RpcResult } from "@app/plugin-host";

export type PersistedHarnessRpcEntry = {
	rpcId: string;
	fingerprint: string;
	expiresAt: number;
	result: RpcResult<unknown>;
};

export type PersistedHarnessRpcIntent = {
  rpcId: string;
  fingerprint: string;
  method: string;
  sessionId?: string;
	authority?: "trusted-host" | "loopback";
	createdAt: number;
	expiresAt: number;
	status: "pending" | "uncertain";
	claimedBy?: string;
	claimHash?: string;
	claimKeyId?: string;
	claimExpiresAt?: number;
};

type PersistedHarnessRpcFile = {
	version: 2;
	identity: string;
	revision?: number;
	entries: PersistedHarnessRpcEntry[];
	intents: PersistedHarnessRpcIntent[];
};

export type HarnessRpcState = {
	entries: PersistedHarnessRpcEntry[];
	intents: PersistedHarnessRpcIntent[];
	revision: number;
};

export const DEFAULT_HARNESS_RPC_LOCK_TTL_MS = 30_000;
export const DEFAULT_HARNESS_RPC_LOCK_RETRY_MS = 5;
export const DEFAULT_HARNESS_RPC_LOCK_WAIT_MS = 5_000;

export type HarnessRpcStoreOptions = {
	lockTtlMs?: number;
	lockRetryMs?: number;
	lockWaitMs?: number;
};

export class HarnessRpcRevisionConflict extends Error {
	readonly code = "rpc-revision-conflict";
	constructor(readonly expectedRevision: number, readonly actualRevision: number) {
		super(`Harness RPC cache revision conflict: expected ${expectedRevision}, found ${actualRevision}`);
		this.name = "HarnessRpcRevisionConflict";
	}
}

export function defaultHarnessRpcCachePath(): string {
	const home = agentHome();
	return join(home, "app-harness-rpc-cache.json");
}

export function harnessRpcIdentity(authToken?: string): string {
	return createHash("sha256").update(authToken ?? "anonymous").digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isRpcResult(value: unknown): value is RpcResult<unknown> {
	if (!isRecord(value) || typeof value.ok !== "boolean") return false;
	if (value.ok) return "value" in value;
	return isRecord(value.error)
		&& typeof value.error.code === "string"
		&& typeof value.error.message === "string"
		&& isRecord(value.error.details);
}

function isEntry(value: unknown): value is PersistedHarnessRpcEntry {
  return isRecord(value)
		&& typeof value.rpcId === "string"
		&& typeof value.fingerprint === "string"
		&& Number.isSafeInteger(value.expiresAt)
		&& isRpcResult(value.result);
}

function isIntent(value: unknown): value is PersistedHarnessRpcIntent {
	return isRecord(value)
		&& typeof value.rpcId === "string"
		&& typeof value.fingerprint === "string"
		&& typeof value.method === "string"
		&& (value.sessionId === undefined || typeof value.sessionId === "string")
		&& (value.authority === undefined || value.authority === "trusted-host" || value.authority === "loopback")
		&& (value.claimKeyId === undefined || typeof value.claimKeyId === "string")
		&& Number.isSafeInteger(value.createdAt)
		&& Number.isSafeInteger(value.expiresAt)
		&& (value.status === "pending" || value.status === "uncertain");
}

export class HarnessRpcStore {
	constructor(
		private readonly path: string,
		private readonly identity: string,
		private readonly options: HarnessRpcStoreOptions = {},
	) {}

	async read(now = Date.now()): Promise<PersistedHarnessRpcEntry[]> {
		return (await this.readState(now)).entries;
	}

	async readState(now = Date.now()): Promise<HarnessRpcState> {
		let parsed: unknown;
		try {
			parsed = JSON.parse(await readFile(this.path, "utf8"));
		} catch {
			return { entries: [], intents: [], revision: 0 };
		}
		if (!isRecord(parsed) || parsed.identity !== this.identity || !Array.isArray(parsed.entries)) {
			return { entries: [], intents: [], revision: 0 };
		}
		const revision = Number.isSafeInteger(parsed.revision) && (parsed.revision as number) >= 0 ? parsed.revision as number : 0;
		const entries = parsed.entries.filter(isEntry).filter((entry) => entry.expiresAt > now);
		const intents = parsed.version === 2 && Array.isArray(parsed.intents)
			? parsed.intents.filter(isIntent).filter((intent) => intent.expiresAt > now)
			: [];
		return { entries, intents, revision };
	}

	async write(entries: readonly PersistedHarnessRpcEntry[]): Promise<void> {
		const body = `${JSON.stringify({ version: 1, identity: this.identity, entries: entries.map((entry) => ({ ...entry })) })}\n`;
		await mkdir(dirname(this.path), { recursive: true });
		const temporary = `${this.path}.${process.pid}.${Date.now()}.tmp`;
		await writeFile(temporary, body, { encoding: "utf8", mode: 0o600 });
		await chmod(temporary, 0o600);
		await rename(temporary, this.path);
	}

	async writeState(entries: readonly PersistedHarnessRpcEntry[], intents: readonly PersistedHarnessRpcIntent[], expectedRevision?: number): Promise<number> {
		const dir = dirname(this.path);
		await mkdir(dir, { recursive: true });
		const retryMs = Math.max(1, this.options.lockRetryMs ?? DEFAULT_HARNESS_RPC_LOCK_RETRY_MS);
		const waitMs = Math.max(retryMs, this.options.lockWaitMs ?? DEFAULT_HARNESS_RPC_LOCK_WAIT_MS);
		const maxRetries = Math.max(1, Math.ceil(waitMs / retryMs));
		const stale = Math.max(5_000, this.options.lockTtlMs ?? DEFAULT_HARNESS_RPC_LOCK_TTL_MS);
		let release: (() => Promise<void>) | undefined;
		try {
			release = await lockfile.lock(this.path, {
				realpath: false,
				stale,
				retries: {
					retries: maxRetries,
					factor: 1,
					minTimeout: retryMs,
					maxTimeout: Math.max(retryMs, 50),
				},
			});
			const current = await this.readState();
			if (expectedRevision !== undefined && current.revision !== expectedRevision) throw new HarnessRpcRevisionConflict(expectedRevision, current.revision);
			const revision = current.revision + 1;
			const payload: PersistedHarnessRpcFile = {
				version: 2,
				identity: this.identity,
				revision,
				entries: entries.map((entry) => ({ ...entry })),
				intents: intents.map((intent) => ({ ...intent })),
			};
			const body = `${JSON.stringify(payload)}\n`;
			const temporary = `${this.path}.${process.pid}.${Date.now()}.tmp`;
			await writeFile(temporary, body, { encoding: "utf8", mode: 0o600 });
			await chmod(temporary, 0o600);
			await rename(temporary, this.path);
			return revision;
		} finally {
			await release?.().catch(() => undefined);
		}
	}
}
