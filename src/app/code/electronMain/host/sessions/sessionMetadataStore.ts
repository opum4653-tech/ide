/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { rm, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { applyPendingStorageRestoreSync, openStorageSync, SettingsStore, agentHome } from "@app/storage";

import { bumpCacheEpoch } from "../../../../platform/agent/node/host/core/cache";
import { ninsorAgentHome } from "../../../../platform/agent/node/host/core/hostPaths";

const NAMESPACE = "session-metadata";
const KEY_PINNED = "pinned";
const KEY_ARCHIVED = "archived";
const KEY_EXPERT_PREFIX = "expert:";
const LEGACY_JSON_FILE = "app-state.json";

export interface ExpertInfo {
  expertId: string;
  expertName: string;
  avatarLocal?: string;
}

export interface SessionMetadataSnapshot {
  pinned: string[];
  archived: string[];
  experts: Record<string, ExpertInfo>;
}

let cachedStore: SessionMetadataStore | null = null;

function defaultDatabasePath(): string {
  return join(ninsorAgentHome(), "app.sqlite");
}

function defaultLegacyJsonPath(): string {
  return join(ninsorAgentHome(), LEGACY_JSON_FILE);
}

function defaultNinsorHome(): string {
  return agentHome();
}

function normalizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function normalizeExpertInfo(value: unknown): ExpertInfo | undefined {
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.expertId !== "string" || typeof candidate.expertName !== "string") {
    return undefined;
  }
  return {
    expertId: candidate.expertId,
    expertName: candidate.expertName,
    ...(typeof candidate.avatarLocal === "string" ? { avatarLocal: candidate.avatarLocal } : {}),
  };
}

export interface SessionMetadataStoreOptions {
   
  databasePath?: string;
   
  legacyJsonPath?: string;
   
  settings?: SettingsStore;
}

export class SessionMetadataStore {
  private readonly settings: SettingsStore;
  private readonly legacyJsonPath: string;
  private migrationPromise: Promise<void> | null = null;
  private migrationDone = false;

  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(options: SessionMetadataStoreOptions = {}) {
    if (options.settings) {
      this.settings = options.settings;
    } else {
      const databasePath = options.databasePath ?? defaultDatabasePath();

      try {
        const applied = applyPendingStorageRestoreSync(databasePath);
        if (applied) {
          // eslint-disable-next-line no-console
          console.warn(
            `[session-metadata] pending restore applied: schema v${applied.schemaVersion}, ` +
              `previous db quarantined at ${applied.quarantined[0] ?? "(none)"}`,
          );
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error("[session-metadata] pending restore failed; keeping current db:", error);
      }
      this.settings = new SettingsStore({
        driver: openStorageSync({ filePath: databasePath }).driver,
      });
    }
    this.legacyJsonPath = options.legacyJsonPath ?? defaultLegacyJsonPath();
  }

  async ensureMigrated(): Promise<void> {
    if (this.migrationDone) return;
    if (this.migrationPromise) return this.migrationPromise;
    this.migrationPromise = this.runMigration().catch((error) => {
       
      this.migrationPromise = null;
      throw error;
    });
    try {
      await this.migrationPromise;
    } finally {

      this.migrationDone = true;
    }
  }

  private async runMigration(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(this.legacyJsonPath, "utf8");
    } catch {
       
      return;
    }
    let parsed: {
      pinned?: unknown;
      archived?: unknown;
      experts?: unknown;
    };
    try {
      parsed = JSON.parse(raw) as typeof parsed;
    } catch {

      return;
    }

    if (this.settings.list(NAMESPACE).length > 0) {
      await rm(this.legacyJsonPath, { force: true });
      return;
    }

    const pinned = normalizeStringList(parsed.pinned);
    const archived = normalizeStringList(parsed.archived);
    const expertsRaw = parsed.experts && typeof parsed.experts === "object"
      ? parsed.experts as Record<string, unknown>
      : {};
    const bulk: Array<{ key: string; value: unknown }> = [
      { key: KEY_PINNED, value: pinned },
      { key: KEY_ARCHIVED, value: archived },
    ];
    for (const [sessionId, info] of Object.entries(expertsRaw)) {
      const normalized = normalizeExpertInfo(info);
      if (normalized) bulk.push({ key: `${KEY_EXPERT_PREFIX}${sessionId}`, value: normalized });
    }
    for (const entry of bulk) {
      this.settings.set(NAMESPACE, entry.key, entry.value);
    }
     
    await rm(this.legacyJsonPath, { force: true });

    bumpCacheEpoch();
  }

  async getPinned(): Promise<string[]> {
    await this.ensureMigrated();
    return normalizeStringList(this.settings.get(NAMESPACE, KEY_PINNED)?.value);
  }

  async getArchived(): Promise<string[]> {
    await this.ensureMigrated();
    return normalizeStringList(this.settings.get(NAMESPACE, KEY_ARCHIVED)?.value);
  }

  async getExpert(sessionId: string): Promise<ExpertInfo | undefined> {
    await this.ensureMigrated();
    return normalizeExpertInfo(
      this.settings.get(NAMESPACE, `${KEY_EXPERT_PREFIX}${sessionId}`)?.value,
    );
  }

  async getAllExperts(): Promise<Record<string, ExpertInfo>> {
    await this.ensureMigrated();
    const out: Record<string, ExpertInfo> = {};
    for (const entry of this.settings.list(NAMESPACE)) {
      if (!entry.key.startsWith(KEY_EXPERT_PREFIX)) continue;
      const sessionId = entry.key.slice(KEY_EXPERT_PREFIX.length);
      const normalized = normalizeExpertInfo(entry.value);
      if (normalized) out[sessionId] = normalized;
    }
    return out;
  }

  async snapshot(): Promise<SessionMetadataSnapshot> {
    await this.ensureMigrated();
    return {
      pinned: normalizeStringList(this.settings.get(NAMESPACE, KEY_PINNED)?.value),
      archived: normalizeStringList(this.settings.get(NAMESPACE, KEY_ARCHIVED)?.value),
      experts: await this.getAllExperts(),
    };
  }

  updateMetadata(update: (snapshot: SessionMetadataSnapshot) => void): Promise<void> {
    const operation = this.writeQueue.then(async () => {
      await this.ensureMigrated();
      const pinned = await this.getPinned();
      const archived = await this.getArchived();
      const experts = await this.getAllExperts();
      const existingExpertIds = new Set(Object.keys(experts));
      const next: SessionMetadataSnapshot = { pinned, archived, experts: { ...experts } };
      update(next);
      this.settings.set(NAMESPACE, KEY_PINNED, next.pinned);
      this.settings.set(NAMESPACE, KEY_ARCHIVED, next.archived);
       
      for (const existing of existingExpertIds) {
        if (!(existing in next.experts)) {
          this.settings.delete(NAMESPACE, `${KEY_EXPERT_PREFIX}${existing}`);
        }
      }
      for (const [sessionId, info] of Object.entries(next.experts)) {
        this.settings.set(NAMESPACE, `${KEY_EXPERT_PREFIX}${sessionId}`, info);
      }
      bumpCacheEpoch();
    });
     
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  async clearAll(): Promise<void> {
    const operation = this.writeQueue.then(async () => {
      await this.ensureMigrated();
      this.settings.deleteNamespace(NAMESPACE);

      await rm(this.legacyJsonPath, { force: true });
      bumpCacheEpoch();
    });
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }
}

export function getSessionMetadataStore(): SessionMetadataStore {
  if (!cachedStore) {
    cachedStore = new SessionMetadataStore();
  }
  return cachedStore;
}

export function __resetSessionMetadataStoreForTest(): void {
  cachedStore = null;
}

export async function __deleteLegacyJsonForTest(path?: string): Promise<void> {
  await rm(path ?? defaultLegacyJsonPath(), { force: true });
}

export async function __writeLegacyJsonForTest(snapshot: {
  pinned?: string[];
  archived?: string[];
  experts?: Record<string, ExpertInfo>;
}, path?: string): Promise<void> {
  await writeFile(
    path ?? defaultLegacyJsonPath(),
    `${JSON.stringify(snapshot, null, 2)}\n`,
    "utf8",
  );
}

export const __testInternals = {
  defaultDatabasePath,
  defaultLegacyJsonPath,
  defaultNinsorHome,
};
