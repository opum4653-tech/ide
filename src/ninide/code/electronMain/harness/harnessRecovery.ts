/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRpcId, isReplayableRpcMethod, rpcError, rpcRequestFingerprint, rpcValue, type ClientRequest } from "@ninide/plugin-host";
import { hashLifecycleSecret, lifecycleEvent } from "@ninide/core-session/lifecycle";
import type { DeepSeekConnectionDispatchContext } from "../deepseek/deepseekRuntime";
import { hashHarnessRecoveryClaim, issueHarnessRecoveryClaim, verifyHarnessRecoveryClaim, verifyHarnessRecoveryClaimWithKeys } from "./harnessRecoveryToken";
import {
  HarnessRpcRevisionConflict,
  HarnessRpcStore,
  harnessRpcIdentity,
  type HarnessRpcState,
  type PersistedHarnessRpcEntry,
  type PersistedHarnessRpcIntent,
} from "./harnessRpcStore";
import { sessionIdOf } from "./harnessFrames";
import { RPC_CACHE_LIMIT, RPC_CACHE_TTL_MS, type CachedRpc, type HarnessServerConfig } from "./harnessTypes";

export class HarnessRpcLedger {
  readonly rpcCache = new Map<string, CachedRpc>();
  readonly rpcIntents = new Map<string, PersistedHarnessRpcIntent>();
  private readonly rpcInFlight = new Map<string, Promise<ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>>>();
  private readonly rpcStore?: HarnessRpcStore;
  readonly rpcCacheReady: Promise<void>;
  rpcPersistQueue = Promise.resolve();
  private rpcPersistedRevision = 0;
  private readonly recoveryQueues = new Map<string, Promise<void>>();
  private readonly lifecycleRevisions = new Map<string, number>();

  constructor(
    private readonly config: HarnessServerConfig,
    private readonly authToken: string,
  ) {
    this.rpcStore = config.rpcCachePath
      ? new HarnessRpcStore(config.rpcCachePath, config.rpcCacheIdentity ?? harnessRpcIdentity(this.authToken))
      : undefined;
    this.rpcCacheReady = this.restoreRpcCache();
  }

  releaseSessionLifecycle(sessionId: string): void {
    this.lifecycleRevisions.delete(sessionId);
  }

  releaseAllSessionsLifecycle(): void {
    this.lifecycleRevisions.clear();
  }

  recoveryStatus(): { pending: number; uncertain: number; byMethod: Record<string, number> } {
    const byMethod: Record<string, number> = {};
    let pending = 0;
    let uncertain = 0;
    for (const intent of this.rpcIntents.values()) {
      if (intent.status === "pending") pending += 1;
      else uncertain += 1;
      byMethod[intent.method] = (byMethod[intent.method] ?? 0) + 1;
    }
    return { pending, uncertain, byMethod };
  }

  isRecoveryMethod(method: string): boolean {
    return method === "recovery.list" || method === "recovery.claim" || method === "recovery.resolve";
  }

  async dispatchCached(message: ClientRequest, context: DeepSeekConnectionDispatchContext): Promise<ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>> {
    await this.rpcCacheReady;
    const now = Date.now();
    for (const [rpcId, entry] of this.rpcCache) if (entry.expiresAt <= now && !entry.pending) this.rpcCache.delete(rpcId);
    for (const [rpcId, intent] of this.rpcIntents) if (intent.expiresAt <= now) this.rpcIntents.delete(rpcId);
    const fingerprint = rpcRequestFingerprint(message);
    const existing = this.rpcCache.get(message.rpcId);
    if (existing) {
      if (existing.fingerprint !== fingerprint) return rpcError(new Error("RPC id was reused with a different request"), "bad-request");
      if (existing.pending) return existing.pending;
      return existing.result;
    }
    const inFlight = this.rpcInFlight.get(message.rpcId);
    if (inFlight) return inFlight;
    const intent = this.rpcIntents.get(message.rpcId);
    if (intent) {
      if (intent.fingerprint !== fingerprint) return rpcError(new Error("RPC id was reused with a different request"), "bad-request");
      return this.uncertainRpcResult(message.rpcId, intent);
    }
    const equivalentIntent = [...this.rpcIntents.values()].find((candidate) => candidate.fingerprint === fingerprint && candidate.expiresAt > now);
    if (equivalentIntent) {
      return rpcError(new Error("An equivalent side-effect RPC is already unresolved; explicit recovery is required"), "rpc-uncertain", {
        rpcId: message.rpcId,
        blockedByRpcId: equivalentIntent.rpcId,
        method: equivalentIntent.method,
        status: equivalentIntent.status,
        recovery: "inspect-side-effect-before-retry",
      });
    }
    const run = this.dispatchFresh(message, context, fingerprint, now);
    this.rpcInFlight.set(message.rpcId, run);
    try {
      return await run;
    } finally {
      if (this.rpcInFlight.get(message.rpcId) === run) this.rpcInFlight.delete(message.rpcId);
    }
  }

  async dispatchRecovery(
    message: ClientRequest,
    context: DeepSeekConnectionDispatchContext = { authority: "loopback", caller: "loopback" },
  ): Promise<ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>> {
    const payload = message.payload && typeof message.payload === "object" && !Array.isArray(message.payload)
      ? (message.payload as Record<string, unknown>)
      : {};
    const rpcId = typeof payload.rpcId === "string" ? payload.rpcId : undefined;
    if (!rpcId || message.method === "recovery.list") return this.dispatchRecoveryUnlocked(message, context);
    const previous = this.recoveryQueues.get(rpcId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(() => this.dispatchRecoveryUnlocked(message, context));
    const marker = run.then(() => undefined, () => undefined);
    this.recoveryQueues.set(rpcId, marker);
    try {
      return await run;
    } finally {
      if (this.recoveryQueues.get(rpcId) === marker) this.recoveryQueues.delete(rpcId);
    }
  }

  private uncertainRpcResult(rpcId: string, intent: PersistedHarnessRpcIntent): ReturnType<typeof rpcError> {
    return rpcError(new Error("RPC outcome is uncertain after host restart; explicit recovery is required"), "rpc-uncertain", {
      rpcId,
      blockedByRpcId: intent.rpcId,
      method: intent.method,
      status: intent.status,
      recovery: "inspect-side-effect-before-retry",
    });
  }

  private recoverySecret(): string | undefined {
    return this.config.recoveryClaimSecret ?? this.config.resumeTokenSecret ?? this.authToken;
  }

  private recoveryKeyId(): string {
    return this.config.recoveryClaimKeyId ?? "default";
  }

  private recoveryVerificationKeys(): readonly { id: string; secret: string; expiresAt?: number }[] {
    const current = this.recoverySecret();
    const configured = this.config.recoveryClaimVerificationKeys ?? [];
    return [
      ...(current ? [{ id: this.recoveryKeyId(), secret: current }] : []),
      ...configured.filter((key) => key.id !== this.recoveryKeyId()),
    ];
  }

  private recoveryIdentity(): string {
    return this.config.recoveryClaimIdentity ?? harnessRpcIdentity(this.authToken);
  }

  private recoveryAuthority(intent: PersistedHarnessRpcIntent): DeepSeekConnectionDispatchContext["authority"] {
    return intent.authority ?? "loopback";
  }

  private recoveryAuthorityError(intent: PersistedHarnessRpcIntent, context: DeepSeekConnectionDispatchContext): ReturnType<typeof rpcError> {
    return rpcError(new Error("recovery caller authority does not match the side-effect authority"), "recovery-authority-invalid", {
      rpcId: intent.rpcId,
      expectedAuthority: this.recoveryAuthority(intent),
      actualAuthority: context.authority,
    });
  }

  private async dispatchRecoveryUnlocked(
    message: ClientRequest,
    context: DeepSeekConnectionDispatchContext = { authority: "loopback", caller: "loopback" },
  ): Promise<ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>> {
    await this.rpcCacheReady;
    try {
      const { validateRpcRequestPayload } = await import("@ninide/plugin-host");
      validateRpcRequestPayload(message.method, message.payload);
    } catch (error) {
      return rpcError(error, "bad-request");
    }
    const payload = message.payload && typeof message.payload === "object" && !Array.isArray(message.payload)
      ? (message.payload as Record<string, unknown>)
      : {};
    const rpcId = typeof payload.rpcId === "string" ? payload.rpcId : undefined;
    if (message.method === "recovery.list") {
      if (Object.keys(payload).length > 0) return rpcError(new Error("recovery.list does not accept fields"), "bad-request");
      return rpcValue({
        intents: [...this.rpcIntents.values()].map((intent) => ({
          rpcId: intent.rpcId,
          method: intent.method,
          status: intent.status,
          createdAt: intent.createdAt,
          expiresAt: intent.expiresAt,
          ...(intent.claimedBy ? { claimedBy: intent.claimedBy } : {}),
          ...(intent.authority ? { authority: intent.authority } : {}),
          ...(intent.claimExpiresAt ? { claimExpiresAt: intent.claimExpiresAt } : {}),
        })),
      });
    }
    if (!rpcId) return rpcError(new Error("recovery rpcId is required"), "bad-request");
    let intent = this.rpcIntents.get(rpcId);
    if (!intent || intent.status !== "uncertain") {
      if (message.method === "recovery.resolve") {
        const cached = this.rpcCache.get(rpcId)?.result;
        if (cached?.ok && cached.value && typeof cached.value === "object" && (cached.value as Record<string, unknown>).recovered === true) {
          const claimant = (cached.value as Record<string, unknown>).claimant;
          const receiptAuthority = cached.value as Record<string, unknown>;
          if (typeof claimant === "string" && claimant === context.caller && (receiptAuthority.authority ?? "loopback") === context.authority) return cached;
          return rpcError(new Error("recovery receipt is bound to a different caller"), "recovery-authority-invalid", { rpcId, caller: context.caller ?? "unknown" });
        }
      }
      return rpcError(new Error("recovery intent was not found or is not uncertain"), "recovery-state-invalid", { rpcId });
    }
    const now = Date.now();
    if (intent.expiresAt <= now) {
      this.rpcIntents.delete(rpcId);
      await this.persistRpcCache();
      return rpcError(new Error("recovery intent has expired"), "recovery-state-invalid", { rpcId });
    }
    if (message.method === "recovery.claim") {
      if (Object.keys(payload).some((key) => !["rpcId", "claimant"].includes(key))) return rpcError(new Error("recovery.claim has an unknown field"), "bad-request");
      const claimant = typeof payload.claimant === "string" && payload.claimant.trim() ? payload.claimant.trim() : undefined;
      if (!claimant) return rpcError(new Error("recovery claimant is required"), "bad-request");
      if (!context.caller || claimant !== context.caller) return rpcError(new Error("recovery claimant does not match caller identity"), "recovery-authority-invalid", { rpcId, caller: context.caller ?? "unknown" });
      if (context.authority !== this.recoveryAuthority(intent)) return this.recoveryAuthorityError(intent, context);
      if (intent.claimExpiresAt !== undefined && intent.claimExpiresAt > now) return rpcError(new Error("recovery intent is already claimed"), "recovery-claim-conflict", { rpcId, claimedBy: intent.claimedBy ?? "unknown", claimExpiresAt: intent.claimExpiresAt });
      const secret = this.recoverySecret();
      if (!secret) return rpcError(new Error("recovery claim signing is unavailable"), "recovery-token-invalid", { rpcId });
      const token = issueHarnessRecoveryClaim(secret, this.recoveryIdentity(), { rpcId, fingerprint: intent.fingerprint, claimant, authority: this.recoveryAuthority(intent) }, undefined, Date.now(), this.recoveryKeyId());
      const claim = verifyHarnessRecoveryClaim(token, secret, this.recoveryIdentity(), Date.now(), this.recoveryAuthority(intent));
      if (!claim) return rpcError(new Error("recovery claim signing failed"), "recovery-token-invalid", { rpcId });
      intent.claimedBy = claimant;
      intent.claimHash = hashHarnessRecoveryClaim(token);
      intent.claimKeyId = claim.keyId ?? this.recoveryKeyId();
      intent.claimExpiresAt = claim.expiresAt;
      try {
        await this.persistRpcCache(true);
      } catch (error) {
        delete intent.claimedBy;
        delete intent.claimHash;
        delete intent.claimKeyId;
        delete intent.claimExpiresAt;
        return rpcError(error, "recovery-state-invalid", { rpcId });
      }
      if (this.rpcStore) {
        const durable = (await this.rpcStore.readState()).intents.find((candidate) => candidate.rpcId === rpcId);
        if (!durable || durable.claimedBy !== claimant || durable.claimHash !== intent.claimHash || durable.claimKeyId !== intent.claimKeyId) {
          if (durable) this.rpcIntents.set(rpcId, { ...durable });
          else this.rpcIntents.delete(rpcId);
          return rpcError(new Error("recovery intent was claimed by another authority"), "recovery-claim-conflict", {
            rpcId,
            claimedBy: durable?.claimedBy ?? "unknown",
            claimExpiresAt: durable?.claimExpiresAt,
          });
        }
      }
      await this.journalRpcLifecycle(intent, "claim", context).catch((error) => this.config.logger?.("failed to journal RPC claim", error));
      return rpcValue({ rpcId, method: intent.method, status: "claimed", claimant, authority: this.recoveryAuthority(intent), expiresAt: claim.expiresAt, token });
    }
    if (Object.keys(payload).some((key) => !["rpcId", "token", "action"].includes(key))) return rpcError(new Error("recovery.resolve has an unknown field"), "bad-request");
    const token = typeof payload.token === "string" ? payload.token : undefined;
    const action = payload.action === "committed" || payload.action === "aborted" ? payload.action : undefined;
    if (context.authority !== this.recoveryAuthority(intent)) return this.recoveryAuthorityError(intent, context);
    let durableEntry: PersistedHarnessRpcEntry | undefined;
    let durableIntent: PersistedHarnessRpcIntent | undefined;
    if (this.rpcStore) {
      const durable = await this.rpcStore.readState();
      durableIntent = durable.intents.find((candidate) => candidate.rpcId === rpcId);
      durableEntry = durable.entries.find((candidate) => candidate.rpcId === rpcId);
      if (!durableIntent) {
        if (!durableEntry?.result.ok || !durableEntry.result.value || typeof durableEntry.result.value !== "object" || (durableEntry.result.value as Record<string, unknown>).recovered !== true) {
          return rpcError(new Error("recovery intent was resolved by another authority"), "recovery-claim-conflict", { rpcId });
        }
      } else {
        intent = durableIntent;
      }
    }
    const claim = token ? verifyHarnessRecoveryClaimWithKeys(token, this.recoveryVerificationKeys(), this.recoveryIdentity(), Date.now(), this.recoveryAuthority(intent)) : undefined;
    if (!claim || claim.rpcId !== rpcId || claim.fingerprint !== intent.fingerprint || claim.claimant !== context.caller || claim.authority !== this.recoveryAuthority(intent) || (intent.claimKeyId !== undefined && claim.keyId !== intent.claimKeyId) || intent.claimHash !== hashHarnessRecoveryClaim(token!)) return rpcError(new Error("recovery claim token is invalid"), "recovery-token-invalid", { rpcId });
    if (durableIntent?.claimHash && durableIntent.claimHash !== hashHarnessRecoveryClaim(token!)) {
      this.rpcIntents.set(rpcId, { ...durableIntent });
      return rpcError(new Error("recovery intent is claimed by another authority"), "recovery-claim-conflict", { rpcId, claimedBy: durableIntent.claimedBy ?? "unknown" });
    }
    if (durableEntry) {
      const durableValue = durableEntry.result.ok && durableEntry.result.value && typeof durableEntry.result.value === "object" ? durableEntry.result.value as Record<string, unknown> : undefined;
      if (!durableValue || durableValue.recovered !== true || durableValue.claimant !== claim.claimant || durableValue.authority !== this.recoveryAuthority(intent)) {
        return rpcError(new Error("recovery receipt is bound to another claimant"), "recovery-claim-conflict", { rpcId });
      }
      return rpcValue({ rpcId, status: durableValue.status === "committed" || durableValue.status === "aborted" ? durableValue.status : action, receipt: { recovered: true, rpcId, status: durableValue.status, claimant: claim.claimant, authority: this.recoveryAuthority(intent) }, claimant: claim.claimant, authority: this.recoveryAuthority(intent) });
    }
    if (intent.claimExpiresAt !== undefined && intent.claimExpiresAt <= now) return rpcError(new Error("recovery claim has expired"), "recovery-token-invalid", { rpcId });
    if (!action) return rpcError(new Error("recovery action must be committed or aborted"), "bad-request", { rpcId });
    const receipt = rpcValue({ recovered: true, rpcId, status: action, claimant: claim.claimant, authority: this.recoveryAuthority(intent) });
    this.rpcCache.set(rpcId, { fingerprint: intent.fingerprint, expiresAt: intent.expiresAt, result: receipt });
    this.rpcIntents.delete(rpcId);
    try {
      await this.persistRpcCache(true);
    } catch (error) {
      this.rpcCache.delete(rpcId);
      this.rpcIntents.set(rpcId, intent);
      return rpcError(error, "recovery-state-invalid", { rpcId });
    }
    if (this.rpcStore) {
      const durable = await this.rpcStore.readState();
      const entry = durable.entries.find((candidate) => candidate.rpcId === rpcId);
      if (entry?.result.ok && entry.result.value && typeof entry.result.value === "object" && (entry.result.value as Record<string, unknown>).recovered === true) {
        const durableValue = entry.result.value as Record<string, unknown>;
        if (durableValue.claimant !== claim.claimant || durableValue.authority !== this.recoveryAuthority(intent)) {
          return rpcError(new Error("recovery receipt is bound to another claimant"), "recovery-claim-conflict", { rpcId });
        }
        return rpcValue({ rpcId, status: durableValue.status === "committed" || durableValue.status === "aborted" ? durableValue.status : action, receipt: { recovered: true, rpcId, status: durableValue.status, claimant: claim.claimant, authority: this.recoveryAuthority(intent) }, claimant: claim.claimant, authority: this.recoveryAuthority(intent) });
      }
    }
    await this.journalRpcLifecycle(intent, "resolve", context, action).catch((error) => this.config.logger?.("failed to journal RPC recovery resolution", error));
    return rpcValue({ rpcId, status: action, receipt: { recovered: true, rpcId, status: action }, claimant: claim.claimant, authority: this.recoveryAuthority(intent) });
  }

  private async dispatchFresh(
    message: ClientRequest,
    context: DeepSeekConnectionDispatchContext,
    fingerprint: string,
    now: number,
  ): Promise<ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>> {
    const sideEffect = this.isSideEffectMethod(message.method);
    if (sideEffect) {
      const sessionId = sessionIdOf(message.payload);
      this.rpcIntents.set(message.rpcId, {
        rpcId: message.rpcId,
        fingerprint,
        method: message.method,
        ...(sessionId ? { sessionId } : {}),
        authority: context.authority,
        createdAt: now,
        expiresAt: now + RPC_CACHE_TTL_MS,
        status: "pending",
      });
      const intent = this.rpcIntents.get(message.rpcId)!;
      try {
        await this.persistRpcCache(true);
      } catch (error) {
        this.rpcIntents.delete(message.rpcId);
        throw error;
      }
      await this.journalRpcLifecycle(intent, "intent", context).catch((error) => this.config.logger?.("failed to journal RPC intent", error));
    }
    const pending = Promise.resolve()
      .then(() => this.config.dispatchRpc(message, context))
      .then((value) => rpcValue(value), (error) => rpcError(error));
    const entry: CachedRpc = { fingerprint, expiresAt: now + RPC_CACHE_TTL_MS, result: rpcError(new Error("RPC request is pending"), "internal"), pending };
    this.rpcCache.set(message.rpcId, entry);
    while (this.rpcCache.size > RPC_CACHE_LIMIT) {
      const oldest = this.rpcCache.keys().next().value;
      if (typeof oldest !== "string") break;
      this.rpcCache.delete(oldest);
    }
    const result = await pending;
    entry.result = result;
    entry.pending = undefined;
    if (!sideEffect) {
      await this.persistRpcCache();
      return result;
    }
    const intent = this.rpcIntents.get(message.rpcId);
    this.rpcIntents.delete(message.rpcId);
    try {
      await this.persistRpcCache(true);
      if (intent) await this.journalRpcLifecycle(intent, "resolve", context, result.ok ? "committed" : "failed").catch((error) => this.config.logger?.("failed to journal RPC resolution", error));
      return result;
    } catch (error) {
      const uncertain = rpcError(new Error("RPC completed but its receipt could not be durably persisted; explicit recovery is required"), "rpc-uncertain", {
        rpcId: message.rpcId,
        method: message.method,
        recovery: "inspect-side-effect-before-retry",
        persistenceError: String(error),
      });
      if (intent) await this.journalRpcLifecycle({ ...intent, status: "uncertain" }, "uncertain", context).catch(() => undefined);
      entry.result = uncertain;
      if (intent) this.rpcIntents.set(message.rpcId, { ...intent, status: "uncertain" });
      await this.persistRpcCache().catch(() => undefined);
      return uncertain;
    }
  }

  private nextLifecycleRevision(sessionId: string): number {
    const revision = (this.lifecycleRevisions.get(sessionId) ?? 0) + 1;
    this.lifecycleRevisions.set(sessionId, revision);
    return revision;
  }

  private async journalRpcLifecycle(
    intent: PersistedHarnessRpcIntent,
    phase: "intent" | "claim" | "resolve" | "uncertain",
    context: DeepSeekConnectionDispatchContext,
    status?: string,
  ): Promise<void> {
    const sessionId = intent.sessionId;
    if (!sessionId || !this.config.lifecycleJournal) return;
    await this.config.lifecycleJournal(sessionId, lifecycleEvent({
      operation: "rpc",
      phase,
      revision: this.nextLifecycleRevision(sessionId),
      sessionId,
      rpcId: intent.rpcId,
      fingerprint: intent.fingerprint,
      method: intent.method,
      status: status ?? intent.status,
      ...(intent.claimHash ? { claimHash: hashLifecycleSecret(intent.claimHash) } : {}),
      ...(context.authority ? { authority: context.authority } : {}),
      ...(context.caller ? { caller: context.caller } : {}),
    }));
  }

  private isSideEffectMethod(method: string): boolean {
    return this.config.sideEffectRpcMethods?.includes(method) === true || !isReplayableRpcMethod(method);
  }

  private async restoreRpcCache(): Promise<void> {
    if (!this.rpcStore) return;
    try {
      const restored = await this.rpcStore.readState();
      this.rpcPersistedRevision = restored.revision;
      for (const entry of restored.entries) this.rpcCache.set(entry.rpcId, { ...entry });
      const uncertainIntents = restored.intents.map((intent) => ({ ...intent, status: "uncertain" as const }));
      for (const intent of uncertainIntents) this.rpcIntents.set(intent.rpcId, intent);
      if (uncertainIntents.length > 0) {
        this.rpcPersistedRevision = await this.rpcStore.writeState(restored.entries, uncertainIntents, restored.revision);
        await Promise.all(uncertainIntents.map((intent) => this.journalRpcLifecycle(intent, "uncertain", { authority: "loopback", caller: "recovery" }).catch((error) => this.config.logger?.("failed to journal uncertain RPC", error))));
      }
      while (this.rpcCache.size > RPC_CACHE_LIMIT) {
        const oldest = this.rpcCache.keys().next().value;
        if (typeof oldest !== "string") break;
        this.rpcCache.delete(oldest);
      }
    } catch (error) {
      this.config.logger?.("failed to restore Harness RPC cache", error);
    }
  }

  private persistRpcCache(fail = false): Promise<void> {
    if (!this.rpcStore) return Promise.resolve();
    const write = this.rpcPersistQueue.catch(() => undefined).then(async () => {
      try {
        await this.persistRpcState(this.persistedRpcEntries(), [...this.rpcIntents.values()]);
      } catch (error) {
        if (!fail) this.config.logger?.("failed to persist Harness RPC cache", error);
        if (fail) throw error;
      }
    });
    this.rpcPersistQueue = write;
    return fail ? write : write.catch(() => undefined);
  }

  private persistedRpcEntries(): PersistedHarnessRpcEntry[] {
    return [...this.rpcCache.entries()]
      .filter(([, entry]) => !entry.pending)
      .map(([rpcId, entry]) => ({ rpcId, fingerprint: entry.fingerprint, expiresAt: entry.expiresAt, result: entry.result }));
  }

  private async persistRpcState(entries: readonly PersistedHarnessRpcEntry[], intents: readonly PersistedHarnessRpcIntent[]): Promise<void> {
    const maxAttempts = 3;
    let localEntries = entries.map((entry) => ({ ...entry }));
    let localIntents = intents.map((intent) => ({ ...intent }));
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        this.rpcPersistedRevision = await this.rpcStore!.writeState(localEntries, localIntents, this.rpcPersistedRevision);
        return;
      } catch (error) {
        if (!(error instanceof HarnessRpcRevisionConflict) || attempt === maxAttempts - 1) throw error;
        const external = await this.rpcStore!.readState();
        const merged = this.mergePersistedRpcState(external, localEntries, localIntents);
        this.absorbReconciledRpcState(external, localEntries, localIntents);
        localEntries = merged.entries;
        localIntents = merged.intents;
        this.rpcPersistedRevision = external.revision;
      }
    }
  }

  private mergePersistedRpcState(external: HarnessRpcState, localEntries: readonly PersistedHarnessRpcEntry[], localIntents: readonly PersistedHarnessRpcIntent[]): HarnessRpcState {
    const entries = new Map(external.entries.map((entry) => [entry.rpcId, { ...entry }]));
    const intents = new Map(external.intents.map((intent) => [intent.rpcId, { ...intent }]));
    for (const entry of localEntries) {
      const current = entries.get(entry.rpcId);
      if (current && current.fingerprint !== entry.fingerprint) throw new HarnessRpcRevisionConflict(this.rpcPersistedRevision, external.revision);
      if (!current) {
        entries.set(entry.rpcId, { ...entry });
        intents.delete(entry.rpcId);
      }
    }
    for (const intent of localIntents) {
      const currentEntry = entries.get(intent.rpcId);
      if (currentEntry) {
        if (currentEntry.fingerprint !== intent.fingerprint) throw new HarnessRpcRevisionConflict(this.rpcPersistedRevision, external.revision);
        continue;
      }
      const currentIntent = intents.get(intent.rpcId);
      if (currentIntent && (currentIntent.fingerprint !== intent.fingerprint || currentIntent.authority !== intent.authority)) {
        throw new HarnessRpcRevisionConflict(this.rpcPersistedRevision, external.revision);
      }
      if (!currentIntent) intents.set(intent.rpcId, { ...intent });
      else if (currentIntent.claimExpiresAt === undefined && intent.claimExpiresAt !== undefined) {
        intents.set(intent.rpcId, { ...currentIntent, claimedBy: intent.claimedBy, claimHash: intent.claimHash, claimKeyId: intent.claimKeyId, claimExpiresAt: intent.claimExpiresAt });
      }
    }
    return { entries: [...entries.values()], intents: [...intents.values()], revision: external.revision };
  }

  private absorbReconciledRpcState(external: HarnessRpcState, localEntries: readonly PersistedHarnessRpcEntry[], localIntents: readonly PersistedHarnessRpcIntent[]): void {
    const localEntryIds = new Set(localEntries.map((entry) => entry.rpcId));
    for (const entry of external.entries) {
      if (!localEntryIds.has(entry.rpcId) && !this.rpcCache.has(entry.rpcId)) this.rpcCache.set(entry.rpcId, { ...entry });
    }
    const localIntentIds = new Set(localIntents.map((intent) => intent.rpcId));
    for (const intent of external.intents) {
      if (!localIntentIds.has(intent.rpcId)) {
        const current = this.rpcIntents.get(intent.rpcId);
        if (!current || intent.claimHash !== undefined || intent.status !== current.status) this.rpcIntents.set(intent.rpcId, { ...intent });
      }
    }
  }
}
