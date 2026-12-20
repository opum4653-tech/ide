/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolveUserDataDir } from "../agentSlot/workerBridge";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { openStorageSync, SettingsDocumentStore } from "@app/storage";
import { casdoorAuth } from "./casdoorAuth";
import { assertOwnerScope, requireTenantPermission } from "./casdoorManagementClient";

const WEBHOOK_SUBSCRIPTION_FILE = "casdoor-webhook-subscriptions.json";
const WEBHOOK_SUBSCRIPTION_SCHEMA_VERSION = 1;
const WEBHOOK_SUBSCRIPTION_NAMESPACE = "casdoor:webhook-subscriptions";

const WEBHOOK_EVENT_TYPES = [
  "user.add",
  "user.update",
  "user.delete",
  "user.add-user",
  "user.remove-user",
  "organization.update",
  "organization.delete",
  "group.update",
  "group.delete",
  "group.add-user",
  "group.remove-user",
  "role.update",
  "role.delete",
  "permission.update",
  "permission.delete",
] as const;

export type CasdoorWebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];
export const CASDOOR_WEBHOOK_EVENT_TYPES: readonly CasdoorWebhookEventType[] = WEBHOOK_EVENT_TYPES;

const webhookSubscriptions = new Map<string, Set<CasdoorWebhookEventType>>();
let webhookSubscriptionsLoaded = false;
let webhookSubscriptionStore: SettingsDocumentStore | null = null;
let legacyMigrationPromise: Promise<void> | null = null;

interface PersistedWebhookSubscriptions {
  schemaVersion: number;
  subscriptions: Record<string, string[]>;
}

function requireUserDataDir(): string {
  const dir = resolveUserDataDir();
  if (!dir) throw new Error("userData directory unavailable");
  return dir;
}

function webhookSubscriptionFilePath(): string {
  return join(requireUserDataDir(), WEBHOOK_SUBSCRIPTION_FILE);
}

function casdoorWebhookStoragePath(): string {
  return join(requireUserDataDir(), "app.sqlite");
}

export function openWebhookSubscriptionStore(): SettingsDocumentStore {
  if (webhookSubscriptionStore) return webhookSubscriptionStore;
  const opened = openStorageSync({ filePath: casdoorWebhookStoragePath(), appVersion: "app-casdoor-management" });
  webhookSubscriptionStore = new SettingsDocumentStore(opened.driver);
  return webhookSubscriptionStore;
}

function webhookSubscriptionStorageKey(tenantId: string): string {
  const issuer = String(casdoorAuth.status().config.issuer ?? "").trim().replace(/\/+$/, "");
  return `${issuer}::${tenantId.trim()}`;
}

async function loadLegacyWebhookSubscriptionsIntoCache(): Promise<void> {
  try {
    let raw: string;
    try {
      raw = await readFile(webhookSubscriptionFilePath(), "utf8");
    } catch {
      return;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedWebhookSubscriptions>;
    if (parsed.schemaVersion !== WEBHOOK_SUBSCRIPTION_SCHEMA_VERSION || !parsed.subscriptions || typeof parsed.subscriptions !== "object") {
      try { await rm(webhookSubscriptionFilePath(), { force: true }); } catch { }
      return;
    }
    for (const [key, values] of Object.entries(parsed.subscriptions)) {
      if (!Array.isArray(values)) continue;
      const normalized = values.map((value) => typeof value === "string" ? normalizeEventType(value) : null).filter((value): value is CasdoorWebhookEventType => Boolean(value));
      webhookSubscriptions.set(key, new Set(normalized));
    }
    const snapshot: Record<string, string[]> = {};
    for (const [key, values] of webhookSubscriptions.entries()) snapshot[key] = Array.from(values);
    openWebhookSubscriptionStore().set(WEBHOOK_SUBSCRIPTION_NAMESPACE, { casdoorSubscriptions: snapshot, schemaVersion: WEBHOOK_SUBSCRIPTION_SCHEMA_VERSION });
    try { await rm(webhookSubscriptionFilePath(), { force: true }); } catch { }
  } catch {
  }
}

function loadWebhookSubscriptions(): void {
  if (webhookSubscriptionsLoaded) return;
  webhookSubscriptionsLoaded = true;
  const stored = openWebhookSubscriptionStore().get(WEBHOOK_SUBSCRIPTION_NAMESPACE);
  if (stored && typeof stored === "object" && stored.casdoorSubscriptions && typeof stored.casdoorSubscriptions === "object") {
    for (const [key, values] of Object.entries(stored.casdoorSubscriptions as Record<string, unknown>)) {
      if (!Array.isArray(values)) continue;
      const normalized = values.map((value) => typeof value === "string" ? normalizeEventType(value) : null).filter((value): value is CasdoorWebhookEventType => Boolean(value));
      webhookSubscriptions.set(key, new Set(normalized));
    }
    return;
  }
  legacyMigrationPromise = loadLegacyWebhookSubscriptionsIntoCache();
}

export async function flushWebhookSubscriptionMigrationForTests(): Promise<void> {
  if (legacyMigrationPromise) await legacyMigrationPromise;
}

function persistWebhookSubscriptions(): void {
  const subscriptions: Record<string, string[]> = {};
  for (const [key, values] of webhookSubscriptions.entries()) subscriptions[key] = Array.from(values);
  openWebhookSubscriptionStore().set(WEBHOOK_SUBSCRIPTION_NAMESPACE, { casdoorSubscriptions: subscriptions, schemaVersion: WEBHOOK_SUBSCRIPTION_SCHEMA_VERSION });
}

function normalizeEventType(input: string): CasdoorWebhookEventType | null {
  const trimmed = input.trim();
  return (WEBHOOK_EVENT_TYPES as readonly string[]).includes(trimmed) ? (trimmed as CasdoorWebhookEventType) : null;
}

export function isWebhookSubscribed(tenantId: string, eventType: string): boolean {
  loadWebhookSubscriptions();
  const bucket = webhookSubscriptions.get(webhookSubscriptionStorageKey(tenantId));
  if (!bucket) return true;
  const normalized = normalizeEventType(eventType);
  if (!normalized) return false;
  return bucket.has(normalized);
}

export interface CasdoorWebhookSubscriptionSnapshot {
  tenantId: string;
  eventTypes: CasdoorWebhookEventType[];
  source: "default-all" | "explicit";
}

export function listCasdoorWebhookSubscriptions(tenantId: string): CasdoorWebhookSubscriptionSnapshot {
  requireTenantPermission("tenant.settings.read");
  const normalizedTenantId = tenantId.trim();
  if (!normalizedTenantId) throw new Error("Reading webhook subscriptions requires a non-empty tenantId");
  assertOwnerScope(normalizedTenantId);
  loadWebhookSubscriptions();
  const bucket = webhookSubscriptions.get(webhookSubscriptionStorageKey(normalizedTenantId));
  if (!bucket) return { tenantId: normalizedTenantId, eventTypes: [...WEBHOOK_EVENT_TYPES], source: "default-all" };
  return { tenantId: normalizedTenantId, eventTypes: Array.from(bucket), source: "explicit" };
}

export function updateCasdoorWebhookSubscriptions(input: { tenantId: string; eventTypes: string[] }): CasdoorWebhookSubscriptionSnapshot {
  requireTenantPermission("tenant.settings.write");
  const tenantId = (input.tenantId ?? "").trim();
  if (!tenantId) throw new Error("Updating webhook subscriptions requires a non-empty tenantId");
  assertOwnerScope(tenantId);
  loadWebhookSubscriptions();
  const normalized = (Array.isArray(input.eventTypes) ? input.eventTypes : []).map(normalizeEventType).filter((type): type is CasdoorWebhookEventType => Boolean(type));
  webhookSubscriptions.set(webhookSubscriptionStorageKey(tenantId), new Set(normalized));
  persistWebhookSubscriptions();
  return { tenantId, eventTypes: normalized, source: "explicit" };
}

export function clearCasdoorWebhookSubscriptions(tenantId: string): void {
  loadWebhookSubscriptions();
  webhookSubscriptions.delete(webhookSubscriptionStorageKey(tenantId));
  persistWebhookSubscriptions();
}

export function resetWebhookSubscriptionsForTests(): void {
  webhookSubscriptions.clear();
  webhookSubscriptionsLoaded = false;
  legacyMigrationPromise = null;
}
