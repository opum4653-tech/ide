/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import {
  CasdoorResourceBackend,
  normalizeCasdoorResourceIdempotencyKey,
  normalizeCasdoorResourceMetadata,
  normalizeCasdoorResourceName,
  type CasdoorBillingOrderInput,
  type CasdoorBillingPlanInput,
  type CasdoorCreditPricing,
  type CasdoorResourceCreateInput,
  type CasdoorResourceRecord,
  type CasdoorResourceType,
  type CasdoorResourceUpdateInput,
  type CasdoorSessionKind,
  type CasdoorTenantPolicyPatch,
} from "@ninide/auth-casdoor";
import { casdoorAuth } from "./casdoorAuth";
import {
  activeContext,
  assertLocalPolicyActive,
  assertLocalPolicyReadable,
  assertType,
  auditResourceOperation,
  authorizeResourceOperation,
  localPolicy,
  MAX_RESOURCES,
  normalizeStore,
  readStore,
  serialized,
  writeStore,
  type CasdoorRemoteContext,
} from "./casdoorResourceStore";
import { buildCreditAndBillingOperations, type CreditWalletSelectionState } from "./casdoorResourceCredits";
import { buildPolicyAndSessionOperations } from "./casdoorResourcePolicy";

export type CasdoorResourceBackendFactory = () => CasdoorResourceBackend | null;

export class CasdoorResourceService {
  private readonly walletState: CreditWalletSelectionState = {
    selectedWalletByContext: new Map<string, string>(),
    loadedWalletSelectionContexts: new Set<string>(),
  };
  private backendFactory: CasdoorResourceBackendFactory = () => {
    const endpoint = process.env.NINIDE_CASDOOR_RESOURCE_API_URL?.trim();
    return endpoint ? new CasdoorResourceBackend(endpoint) : null;
  };
  private readonly creditsOps = buildCreditAndBillingOperations({
    creditContext: () => this.creditContext(),
    assertCreditPermission: (action) => this.assertCreditPermission(action),
    assertBillingCatalogPermission: () => this.assertBillingCatalogPermission(),
  }, this.walletState);
  private readonly policyOps = buildPolicyAndSessionOperations({
    remoteContext: () => this.remoteContext(),
    assertPolicyPermission: (action) => this.assertPolicyPermission(action),
    assertLifecyclePermission: () => this.assertLifecyclePermission(),
    assertAuditPermission: () => this.assertAuditPermission(),
  });

  setBackendFactory(factory: CasdoorResourceBackendFactory | null): void {
    this.backendFactory = factory ?? (() => null);
  }

  private remoteBackend(): CasdoorResourceBackend | null {
    return this.backendFactory();
  }

  private remoteContext(): CasdoorRemoteContext | null {
    const backend = this.remoteBackend();
    if (!backend) return null;
    const context = activeContext();
    const token = casdoorAuth.getAccessToken();
    if (!token) throw new Error("Enterprise session expired; refresh and retry");
    return { ...context, token, backend };
  }

  private assertPolicyPermission(action: "read" | "write"): void {
    if (!casdoorAuth.authorize({ permission: `tenant.policy.${action}` as never })) throw new Error("Current account lacks tenant policy permission");
  }

  private assertLifecyclePermission(): void {
    if (!casdoorAuth.authorize({ permission: "tenant.lifecycle.write" })) throw new Error("Current account lacks tenant lifecycle permission");
  }

  private assertCreditPermission(action: "read" | "write"): void {
    const permission = action === "read" ? "tenant.billing.read" : "tenant.billing.write";
    if (!casdoorAuth.authorize({ permission: permission as never })) throw new Error("Current account lacks credit permission");
  }

  private assertBillingCatalogPermission(): void {
    const authorized = casdoorAuth.authorize({ permission: "tenant.billing.catalog.write" as never })
      || casdoorAuth.authorize({ permission: "billing.catalog.write" as never })
      || casdoorAuth.authorize({ capability: "tenant.billing.manage" as never });
    if (!authorized) throw new Error("Current account lacks billing catalog write permission");
  }

  private creditContext(): CasdoorRemoteContext {
    const remote = this.remoteContext();
    if (!remote) throw new Error("Resource Gateway is not configured; enterprise credit ledger is unavailable");
    return remote;
  }

  private async assertAuditPermission(): Promise<void> {
    if (!casdoorAuth.authorize({ permission: "tenant.audit.read" })) throw new Error("Current account lacks audit read permission");
  }

  getSelectedWalletId = () => this.creditsOps.getSelectedWalletId();
  getSelectedCreditWalletId = () => this.creditsOps.getSelectedCreditWalletId();
  listCreditWallets = () => this.creditsOps.listCreditWallets();
  getSelectedCreditWalletCredits = () => this.creditsOps.getSelectedCreditWalletCredits();
  listSelectedCreditWalletLedger = (limit = 100) => this.creditsOps.listSelectedCreditWalletLedger(limit);
  selectCreditWallet = (walletId?: string) => this.creditsOps.selectCreditWallet(walletId);
  getCredits = (subject?: string) => this.creditsOps.getCredits(subject);
  listCreditLedger = (limit = 100, subject?: string) => this.creditsOps.listCreditLedger(limit, subject);
  getCreditReconciliation = (since?: string, until?: string, walletId?: string) => this.creditsOps.getCreditReconciliation(since, until, walletId);
  getCreditReconciliationExport = (since?: string, until?: string, walletId?: string) => this.creditsOps.getCreditReconciliationExport(since, until, walletId);
  listCreditPricing = () => this.creditsOps.listCreditPricing();
  quoteCredits = (input: { model: string; promptTokens: number; completionTokens: number }) => this.creditsOps.quoteCredits(input);
  updateCreditPricing = (input: Omit<CasdoorCreditPricing, "updatedAt" | "updatedBy">) => this.creditsOps.updateCreditPricing(input);
  grantCredits = (input: { subject?: string; amount: number; type?: "grant"; reason?: string; validDays?: number; idempotencyKey: string }) => this.creditsOps.grantCredits(input);
  issueWelcomeCredit = (input: { subject?: string; idempotencyKey: string }) => this.creditsOps.issueWelcomeCredit(input);
  reserveCredits = (input: { amount?: number; model?: string; promptTokens?: number; completionTokens?: number; idempotencyKey: string; reason?: string }) => this.creditsOps.reserveCredits(input);
  settleCredits = (input: { reservationKey: string; amount: number; model?: string; promptTokens?: number; completionTokens?: number; newApiRequestId?: string; reason?: string }) => this.creditsOps.settleCredits(input);
  releaseCredits = (reservationKey: string) => this.creditsOps.releaseCredits(reservationKey);
  expireCredits = (subject?: string) => this.creditsOps.expireCredits(subject);
  listBillingPlans = () => this.creditsOps.listBillingPlans();
  getBillingSubscription = () => this.creditsOps.getBillingSubscription();
  upsertBillingPlan = (input: CasdoorBillingPlanInput) => this.creditsOps.upsertBillingPlan(input);
  listBillingOrders = (limit = 100, subject?: string) => this.creditsOps.listBillingOrders(limit, subject);
  createBillingOrder = (input: CasdoorBillingOrderInput) => this.creditsOps.createBillingOrder(input);
  refundBillingOrder = (orderNo: string) => this.creditsOps.refundBillingOrder(orderNo);
  expireBillingOrder = (orderNo: string) => this.creditsOps.expireBillingOrder(orderNo);

  getTenantPolicy = () => this.policyOps.getTenantPolicy();
  getRuntimePolicy = () => this.policyOps.getRuntimePolicy();
  getAiCapabilities = () => this.policyOps.getAiCapabilities();
  getCommercialModelCatalog = () => this.policyOps.getCommercialModelCatalog();
  assertAiModelCapability = (modelId: string) => this.policyOps.assertAiModelCapability(modelId);
  assertRuntimePolicy = (action: "prompt" | "model" | "mcp", value?: string) => this.policyOps.assertRuntimePolicy(action, value);
  recordRuntimeUsage = (tokens: number, points = 0) => this.policyOps.recordRuntimeUsage(tokens, points);
  updateTenantPolicy = (patch: CasdoorTenantPolicyPatch) => this.policyOps.updateTenantPolicy(patch);
  listTenantAudit = (limit = 100) => this.policyOps.listTenantAudit(limit);
  setMemberRevocation = (subject: string, revoked: boolean, reason?: string) => this.policyOps.setMemberRevocation(subject, revoked, reason);
  deliverCasdoorWebhook = (event: { type: string; action: string; organization: string; user?: string; group?: string; role?: string; permission?: string; target?: string }, signatureSecret: string) => this.policyOps.deliverCasdoorWebhook(event, signatureSecret);
  listMemberRevocations = () => this.policyOps.listMemberRevocations();
  registerSession = (input: { sessionId: string; kind?: CasdoorSessionKind; scopes?: string[]; deviceFingerprint?: string; metadata?: Record<string, string | number | boolean | null> }) => this.policyOps.registerSession(input);
  listSessions = (limit = 100) => this.policyOps.listSessions(limit);
  unregisterSession = (sessionId: string) => this.policyOps.unregisterSession(sessionId);
  gatewayHealth = () => this.policyOps.gatewayHealth();
  tenantHealth = () => this.policyOps.tenantHealth();

  async list(type?: CasdoorResourceType): Promise<CasdoorResourceRecord[]> {
    const remote = this.remoteContext();
    if (remote) {
      if (type) {
        const resourceType = assertType(type);
        await authorizeResourceOperation(remote.tenantId, resourceType, "read");
        return remote.backend.list(remote.token, remote.tenantId, resourceType);
      }
      const resources = await Promise.all(
        (["project", "knowledge_base", "storage_connection"] as const).map(async (resourceType) => {
          try {
            await authorizeResourceOperation(remote.tenantId, resourceType, "read");
            return remote.backend.list(remote.token, remote.tenantId, resourceType);
          } catch {
            return [];
          }
        }),
      );
      return resources.flat();
    }
    const { tenantId } = activeContext();
    if (type) {
      await authorizeResourceOperation(tenantId, assertType(type), "read");
      const store = await readStore();
      assertLocalPolicyReadable(localPolicy(store, tenantId));
      return store.resources.filter((resource) => resource.tenantId === tenantId && resource.type === type);
    }
    const checks = await Promise.allSettled(
      (["project", "knowledge_base", "storage_connection"] as const).map((resourceType) => authorizeResourceOperation(tenantId, resourceType, "read").then(() => resourceType)),
    );
    const allowedTypes = new Set(checks.flatMap((check) => check.status === "fulfilled" ? [check.value] : []));
    const store = await readStore();
    assertLocalPolicyReadable(localPolicy(store, tenantId));
    return store.resources.filter((resource) => resource.tenantId === tenantId && allowedTypes.has(resource.type));
  }

  async get(id: string): Promise<CasdoorResourceRecord> {
    const remote = this.remoteContext();
    if (remote) {
      const resource = await remote.backend.get(remote.token, remote.tenantId, id);
      await authorizeResourceOperation(remote.tenantId, resource.type, "read", resource.id);
      return resource;
    }
    const { tenantId } = activeContext();
    const resourceId = id.trim();
    const store = await readStore();
    assertLocalPolicyReadable(localPolicy(store, tenantId));
    const resource = store.resources.find((entry) => entry.id === resourceId && entry.tenantId === tenantId);
    if (!resource) throw new Error("Enterprise resource does not exist");
    await authorizeResourceOperation(tenantId, resource.type, "read", resource.id);
    return resource;
  }

  async create(input: CasdoorResourceCreateInput): Promise<CasdoorResourceRecord> {
    const remote = this.remoteContext();
    if (remote) {
      const type = assertType(input?.type);
      const name = normalizeCasdoorResourceName(input?.name);
      if (!name) throw new Error("Enterprise resource name cannot be empty");
      await authorizeResourceOperation(remote.tenantId, type, "create");
      const resource = await remote.backend.create(remote.token, remote.tenantId, { ...input, type, name });
      await auditResourceOperation("success", type, "create", remote.tenantId, resource.id);
      return resource;
    }
    const { tenantId, subject } = activeContext();
    const type = assertType(input?.type);
    const name = normalizeCasdoorResourceName(input?.name);
    if (!name) throw new Error("Enterprise resource name cannot be empty");
    await authorizeResourceOperation(tenantId, type, "create");
    return serialized(async () => {
      const store = await readStore();
      const policy = localPolicy(store, tenantId);
      assertLocalPolicyActive(policy);
      const idempotencyKey = normalizeCasdoorResourceIdempotencyKey(input?.idempotencyKey);
      const previousId = idempotencyKey ? store.idempotency[`${subject}:${idempotencyKey}`] : undefined;
      const previous = previousId && store.resources.find((resource) => resource.id === previousId);
      if (previous) return previous;
      if (store.resources.filter((resource) => resource.tenantId === tenantId).length >= policy.maxResources) throw new Error("Current tenant resource quota exhausted");
      const now = new Date().toISOString();
      const resource: CasdoorResourceRecord = { id: randomUUID(), tenantId, ownerSubject: subject, type, name, metadata: normalizeCasdoorResourceMetadata(input.metadata), createdAt: now, updatedAt: now, version: 1 };
      store.resources.push(resource);
      if (idempotencyKey) store.idempotency[`${subject}:${idempotencyKey}`] = resource.id;
      const idempotencyEntries = Object.entries(store.idempotency);
      if (idempotencyEntries.length > MAX_RESOURCES) store.idempotency = Object.fromEntries(idempotencyEntries.slice(-MAX_RESOURCES));
      store.resources = store.resources.slice(-MAX_RESOURCES);
      await writeStore(store);
      await auditResourceOperation("success", type, "create", tenantId, resource.id);
      return resource;
    });
  }

  async update(id: string, input: CasdoorResourceUpdateInput): Promise<CasdoorResourceRecord> {
    const remote = this.remoteContext();
    if (remote) {
      const existing = await remote.backend.get(remote.token, remote.tenantId, id);
      await authorizeResourceOperation(remote.tenantId, existing.type, "update", existing.id);
      const resource = await remote.backend.update(remote.token, remote.tenantId, id, input);
      await auditResourceOperation("success", existing.type, "update", remote.tenantId, resource.id);
      return resource;
    }
    const { tenantId } = activeContext();
    return serialized(async () => {
      const store = await readStore();
      assertLocalPolicyActive(localPolicy(store, tenantId));
      const index = store.resources.findIndex((resource) => resource.id === id.trim() && resource.tenantId === tenantId);
      const resource = index >= 0 ? store.resources[index] : undefined;
      if (!resource) throw new Error("Enterprise resource does not exist");
      if (!Number.isInteger(input?.expectedVersion) || input.expectedVersion !== resource.version) throw new Error("Enterprise resource version changed; refresh and retry");
      await authorizeResourceOperation(tenantId, resource.type, "update", resource.id);
      const name = input.name === undefined ? resource.name : normalizeCasdoorResourceName(input.name);
      if (!name) throw new Error("Enterprise resource name cannot be empty");
      const updated: CasdoorResourceRecord = { ...resource, name, metadata: input.metadata === undefined ? resource.metadata : normalizeCasdoorResourceMetadata(input.metadata), updatedAt: new Date().toISOString(), version: resource.version + 1 };
      store.resources[index] = updated;
      await writeStore(store);
      await auditResourceOperation("success", resource.type, "update", tenantId, resource.id);
      return updated;
    });
  }

  async delete(id: string, expectedVersion: number): Promise<{ ok: true }> {
    const remote = this.remoteContext();
    if (remote) {
      const existing = await remote.backend.get(remote.token, remote.tenantId, id);
      await authorizeResourceOperation(remote.tenantId, existing.type, "delete", existing.id);
      const result = await remote.backend.delete(remote.token, remote.tenantId, id, expectedVersion);
      await auditResourceOperation("success", existing.type, "delete", remote.tenantId, existing.id);
      return result;
    }
    const { tenantId } = activeContext();
    return serialized(async () => {
      const store = await readStore();
      assertLocalPolicyActive(localPolicy(store, tenantId));
      const index = store.resources.findIndex((resource) => resource.id === id.trim() && resource.tenantId === tenantId);
      const resource = index >= 0 ? store.resources[index] : undefined;
      if (!resource) throw new Error("Enterprise resource does not exist");
      if (!Number.isInteger(expectedVersion) || expectedVersion !== resource.version) throw new Error("Enterprise resource version changed; refresh and retry");
      await authorizeResourceOperation(tenantId, resource.type, "delete", resource.id);
      store.resources.splice(index, 1);
      for (const [key, value] of Object.entries(store.idempotency)) if (value === resource.id) delete store.idempotency[key];
      await writeStore(store);
      await auditResourceOperation("success", resource.type, "delete", tenantId, resource.id);
      return { ok: true };
    });
  }
}

export const casdoorResources = new CasdoorResourceService();
export const __casdoorResourceTestables = { normalizeStore, CasdoorResourceService };
