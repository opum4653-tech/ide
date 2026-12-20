/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getAllWindowsViaBridge, resolveUserDataDir } from "../agentSlot/workerBridge";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openStorage, type OpenStorageResult, SettingsDocumentStore } from "@app/storage";
import {
  CasdoorResourceBackend,
  isCasdoorResourceType,
  normalizeCasdoorResourceMetadata,
  normalizeCasdoorResourceName,
  type CasdoorResourceRecord,
  type CasdoorResourceType,
  type CasdoorTenantPolicy,
} from "@app/auth-casdoor";
import { casdoorAuth } from "./casdoorAuth";
import { casdoorAudit } from "./casdoorAudit";
import { isWebhookSubscribed } from "./casdoorManagement";

const RESOURCE_FILE = "casdoor-tenant-resources.json";
const WALLET_SELECTION_FILE = "casdoor-credit-wallet-selection.json";
export const MAX_RESOURCES = 10_000;
const RESOURCE_NAMESPACE = "casdoor:tenant-resources";

export type CasdoorRemoteContext = {
  tenantId: string;
  token: string;
  backend: CasdoorResourceBackend;
};

export type ResourceStore = {
  schemaVersion: 3;
  resources: CasdoorResourceRecord[];
  idempotency: Record<string, string>;
  tenantPolicies: Record<string, CasdoorTenantPolicy>;
  runtimeUsage: Record<string, { date: string; tokens: number; points?: number; reservedPoints?: number }>;
};

let resourceStoreStore: SettingsDocumentStore | null = null;
let resourceStoreStoragePromise: Promise<SettingsDocumentStore> | null = null;
let resourceStoreLegacyImported = false;
let writeQueue = Promise.resolve();
let walletSelectionWriteQueue = Promise.resolve();

function requireUserDataDir(): string {
  const dir = resolveUserDataDir();
  if (!dir) throw new Error("userData directory unavailable");
  return dir;
}

function resourcePath(): string {
  return join(requireUserDataDir(), RESOURCE_FILE);
}

export function emptyStore(): ResourceStore {
  return { schemaVersion: 3, resources: [], idempotency: {}, tenantPolicies: {}, runtimeUsage: {} };
}

export function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function normalizeStore(value: unknown): ResourceStore {
  if (!value || typeof value !== "object") return emptyStore();
  const objectValue = value as Record<string, unknown>;
  const resources = Array.isArray(objectValue.resources)
    ? objectValue.resources.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const item = entry as Record<string, unknown>;
      const id = typeof item.id === "string" ? item.id.trim() : "";
      const tenantId = typeof item.tenantId === "string" ? item.tenantId.trim() : "";
      const ownerSubject = typeof item.ownerSubject === "string" ? item.ownerSubject.trim() : "";
      const type = item.type;
      const name = normalizeCasdoorResourceName(item.name);
      const createdAt = typeof item.createdAt === "string" ? item.createdAt : "";
      const updatedAt = typeof item.updatedAt === "string" ? item.updatedAt : "";
      const version = typeof item.version === "number" && Number.isInteger(item.version) ? item.version : 0;
      if (!id || !tenantId || !ownerSubject || !isCasdoorResourceType(type) || !name || !createdAt || !updatedAt || version < 1) return [];
      return [{ id, tenantId, ownerSubject, type, name, metadata: normalizeCasdoorResourceMetadata(item.metadata), createdAt, updatedAt, version } satisfies CasdoorResourceRecord];
    })
    : [];
  const idempotency: Record<string, string> = {};
  if (objectValue.idempotency && typeof objectValue.idempotency === "object") {
    for (const [key, id] of Object.entries(objectValue.idempotency as Record<string, unknown>)) {
      if (/^[a-zA-Z0-9_.:-]{1,120}$/.test(key) && typeof id === "string" && resources.some((resource) => resource.id === id)) idempotency[key] = id;
    }
  }
  const tenantPolicies: Record<string, CasdoorTenantPolicy> = {};
  if (objectValue.tenantPolicies && typeof objectValue.tenantPolicies === "object") {
    for (const [tenantId, entry] of Object.entries(objectValue.tenantPolicies as Record<string, unknown>)) {
      if (!/^[a-zA-Z0-9_.:/-]{1,200}$/.test(tenantId) || !entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const status = item.status === "suspended" || item.status === "archived" ? item.status : item.status === "active" ? "active" : undefined;
      const maxResources = typeof item.maxResources === "number" && Number.isInteger(item.maxResources) ? item.maxResources : 0;
      const updatedAt = typeof item.updatedAt === "string" && item.updatedAt ? item.updatedAt : "";
      if (!status || maxResources < 1 || !updatedAt) continue;
      const modelAllowlist = Array.isArray(item.modelAllowlist) ? [...new Set(item.modelAllowlist.filter((e): e is string => typeof e === "string").map((e) => e.trim()).filter(Boolean))].slice(0, 256) : undefined;
      const mcpAllowlist = Array.isArray(item.mcpAllowlist) ? [...new Set(item.mcpAllowlist.filter((e): e is string => typeof e === "string").map((e) => e.trim()).filter(Boolean))].slice(0, 256) : undefined;
      const maxTokensPerDay = typeof item.maxTokensPerDay === "number" && Number.isInteger(item.maxTokensPerDay) && item.maxTokensPerDay >= 0 ? item.maxTokensPerDay : undefined;
      const maxPointsPerDay = typeof item.maxPointsPerDay === "number" && Number.isSafeInteger(item.maxPointsPerDay) && item.maxPointsPerDay >= 0 ? item.maxPointsPerDay : undefined;
      const newApiGroup = typeof item.newApiGroup === "string" && /^[a-zA-Z0-9_.:-]{1,120}$/.test(item.newApiGroup.trim()) ? item.newApiGroup.trim() : undefined;
      const tokensUsedToday = typeof item.tokensUsedToday === "number" && Number.isInteger(item.tokensUsedToday) && item.tokensUsedToday >= 0 ? item.tokensUsedToday : undefined;
      const version = typeof item.version === "number" && Number.isInteger(item.version) && item.version >= 1 ? item.version : 1;
      tenantPolicies[tenantId] = {
        status,
        maxResources,
        version,
        updatedAt,
        ...(typeof item.updatedBy === "string" ? { updatedBy: item.updatedBy } : {}),
        ...(modelAllowlist ? { modelAllowlist } : {}),
        ...(mcpAllowlist ? { mcpAllowlist } : {}),
        ...(item.killSwitch === true ? { killSwitch: true } : {}),
        ...(maxTokensPerDay === undefined ? {} : { maxTokensPerDay }),
        ...(maxPointsPerDay === undefined ? {} : { maxPointsPerDay }),
        ...(tokensUsedToday === undefined ? {} : { tokensUsedToday }),
        ...(newApiGroup ? { newApiGroup } : {}),
      };
    }
  }
  const runtimeUsage: ResourceStore["runtimeUsage"] = {};
  if (objectValue.runtimeUsage && typeof objectValue.runtimeUsage === "object") {
    for (const [tenantId, entry] of Object.entries(objectValue.runtimeUsage as Record<string, unknown>)) {
      if (!/^[a-zA-Z0-9_.:/-]{1,200}$/.test(tenantId) || !entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date) && typeof item.tokens === "number" && Number.isInteger(item.tokens) && item.tokens >= 0) {
        runtimeUsage[tenantId] = {
          date: item.date,
          tokens: Math.min(item.tokens, 2_000_000_000),
          ...(typeof item.points === "number" && Number.isSafeInteger(item.points) && item.points >= 0 ? { points: item.points } : {}),
          ...(typeof item.reservedPoints === "number" && Number.isSafeInteger(item.reservedPoints) && item.reservedPoints >= 0 ? { reservedPoints: item.reservedPoints } : {}),
        };
      }
    }
  }
  return { schemaVersion: 3, resources: resources.slice(-MAX_RESOURCES), idempotency, tenantPolicies, runtimeUsage };
}

async function openResourceStoreStorage(): Promise<SettingsDocumentStore> {
  if (resourceStoreStore) return resourceStoreStore;
  if (!resourceStoreStoragePromise) {
    const path = join(requireUserDataDir(), "app.sqlite");
    resourceStoreStoragePromise = (async () => {
      const opened: OpenStorageResult = await openStorage({ filePath: path, appVersion: "app-casdoor-resources" });
      const store = new SettingsDocumentStore(opened.driver);
      if (!resourceStoreLegacyImported) {
        try {
          const legacy = JSON.parse(await readFile(resourcePath(), "utf8"));
          if (legacy && typeof legacy === "object" && !Array.isArray(legacy)) {
            store.set(RESOURCE_NAMESPACE, legacy as Record<string, unknown>);
          }
          await rm(resourcePath(), { force: true });
        } catch { }
        resourceStoreLegacyImported = true;
      }
      return store;
    })();
  }
  const store = await resourceStoreStoragePromise;
  resourceStoreStore = store;
  return store;
}

export async function readStore(): Promise<ResourceStore> {
  try {
    const store = await openResourceStoreStorage();
    const value = store.get(RESOURCE_NAMESPACE);
    if (!value || Object.keys(value).length === 0) return emptyStore();
    return normalizeStore(value);
  } catch {
    return emptyStore();
  }
}

export async function writeStore(store: ResourceStore): Promise<void> {
  const storage = await openResourceStoreStorage();
  storage.set(RESOURCE_NAMESPACE, store as unknown as Record<string, unknown>);
}

export function activeContext(): { tenantId: string; subject: string } {
  const status = casdoorAuth.status();
  const tenantId = status.tenantContext.activeTenantId;
  const subject = status.identity?.subject;
  if (!status.config.configured || status.status !== "signed_in" || !tenantId || !subject) {
    throw new Error("Sign in and select an enterprise tenant first");
  }
  return { tenantId, subject };
}

export function assertType(type: unknown): CasdoorResourceType {
  if (!isCasdoorResourceType(type)) throw new Error("Unsupported enterprise resource type");
  return type;
}

export function localPolicy(store: ResourceStore, tenantId: string): CasdoorTenantPolicy {
  return store.tenantPolicies[tenantId] ?? { status: "active", maxResources: MAX_RESOURCES, version: 1, updatedAt: new Date(0).toISOString() };
}

export function assertLocalPolicyActive(policy: CasdoorTenantPolicy): void {
  if (policy.status === "suspended") throw new Error("Current tenant is suspended");
  if (policy.status === "archived") throw new Error("Current tenant is archived");
}

export function assertLocalPolicyWritable(policy: CasdoorTenantPolicy): void {
  assertLocalPolicyActive(policy);
}

export function assertLocalPolicyReadable(policy: CasdoorTenantPolicy): void {
  if (policy.status === "suspended") throw new Error("Current tenant is suspended");
}

export function defaultRuntimePolicy(): CasdoorTenantPolicy {
  return { status: "active", maxResources: MAX_RESOURCES, version: 1, updatedAt: new Date(0).toISOString() };
}

export async function authorizeResourceOperation(tenantId: string, type: CasdoorResourceType, action: "create" | "read" | "update" | "delete", resourceId?: string): Promise<void> {
  const capability = type === "project" ? "team.workspace" : "cloud.sync";
  if (!casdoorAuth.authorize({ capability })) throw new Error("Current account lacks capability for this enterprise resource");
  const config = casdoorAuth.status().config;
  if (!config.enforcerId || !process.env.APP_CASDOOR_CLIENT_SECRET) return;
  const allowed = await casdoorAuth.authorizeResourceRemotely({ tenantId, resource: type, resourceId, action });
  if (!allowed) throw new Error("Current account lacks permission to access this tenant resource");
}

export async function auditResourceOperation(outcome: "success" | "failure", type: CasdoorResourceType, action: string, tenantId: string, resourceId?: string, reason?: string): Promise<void> {
  await casdoorAudit.record({ event: "tenant.resource", outcome, tenantId, subject: casdoorAuth.status().identity?.subject, resource: resourceId ? `${type}/${resourceId}` : type, action, reason });
}

export function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation, operation);
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

function walletSelectionPath(): string {
  return join(requireUserDataDir(), WALLET_SELECTION_FILE);
}

export async function readWalletSelections(): Promise<Record<string, string>> {
  try {
    const raw = await readFile(walletSelectionPath(), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([key, value]) => /^[a-zA-Z0-9_.:/-]{1,320}$/.test(key) && typeof value === "string" && /^[a-zA-Z0-9_.:-]{1,120}$/.test(value)) as Array<[string, string]>);
  } catch {
    return {};
  }
}

export function persistWalletSelection(contextKey: string, walletId: string | undefined): Promise<void> {
  const operation = walletSelectionWriteQueue.then(async () => {
    const selections = await readWalletSelections();
    if (walletId) selections[contextKey] = walletId;
    else delete selections[contextKey];
    await mkdir(requireUserDataDir(), { recursive: true });
    const temporary = `${walletSelectionPath()}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(selections), { mode: 0o600 });
    await rename(temporary, walletSelectionPath());
  }, async () => undefined);
  walletSelectionWriteQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export function broadcastCasdoorWebhook(
  event: { type: string; action: string; organization: string; user?: string; group?: string; role?: string; permission?: string; target?: string },
  impacted: string[],
): void {
  const tenantId = event.organization ?? "*";
  const eventKey = `${event.type}.${event.action}`;
  if (!isWebhookSubscribed(tenantId, eventKey)) return;
  for (const win of getAllWindowsViaBridge() as Array<{ isDestroyed?: () => boolean; webContents?: { send?: (ch: string, payload: unknown) => void } }>) {
    if (win.isDestroyed?.()) continue;
    win.webContents?.send?.("casdoor://casdoor-webhook", { ...event, impacted, at: new Date().toISOString() });
  }
}

export function broadcastMemberRevocation(tenantId: string, subject: string, revoked: boolean, reason?: string): void {
  for (const win of getAllWindowsViaBridge() as Array<{ isDestroyed?: () => boolean; webContents?: { send?: (ch: string, payload: unknown) => void } }>) {
    if (win.isDestroyed?.()) continue;
    win.webContents?.send?.("casdoor://member-revocation", { tenantId, subject, revoked, reason: reason ?? null, at: new Date().toISOString() });
  }
}
