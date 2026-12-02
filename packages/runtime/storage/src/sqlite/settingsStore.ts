/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SqliteDriver } from "./driver";
import { SettingsRegistry, type StoredSetting } from "./settings";

export type SettingsValidator = (value: unknown) => string | undefined;

export interface SettingsNamespaceStats {
  namespace: string;
  keyCount: number;
  versions: Record<number, number>;
}

export interface SettingsStoreOptions {
  driver: SqliteDriver;
  now?: () => string;

  validators?: Map<string, SettingsValidator>;
}

export class SettingsStore {
  private readonly registry: SettingsRegistry;
  private readonly now: () => string;
  private readonly validators: Map<string, SettingsValidator>;

  constructor(options: SettingsStoreOptions) {
    this.registry = new SettingsRegistry(options.driver, options.now);
    this.now = options.now ?? (() => new Date().toISOString());
    this.validators = options.validators ?? new Map();
  }

  setSchema(namespace: string, validator: SettingsValidator): void {
    this.validators.set(namespace, validator);
  }

  clearSchema(namespace: string): void {
    this.validators.delete(namespace);
  }

  set(namespace: string, key: string, value: unknown, version = 1): StoredSetting {
    this.validate(namespace, value);
    return this.registry.set(namespace, key, value, version);
  }

  async setAsync(namespace: string, key: string, value: unknown, version = 1): Promise<StoredSetting> {
    this.validate(namespace, value);
    return this.registry.setAsync(namespace, key, value, version);
  }

  get(namespace: string, key: string): StoredSetting | undefined {
    return this.registry.get(namespace, key);
  }

  getStrict(namespace: string, key: string): StoredSetting | undefined {
    return this.registry.getStrict(namespace, key);
  }

  list(namespace?: string): StoredSetting[] {
    return this.registry.list(namespace);
  }

  listNamespaces(): string[] {
    const seen = new Set<string>();
    for (const entry of this.registry.list()) {
      seen.add(entry.namespace);
    }
    return [...seen].sort();
  }

  namespaceStats(): SettingsNamespaceStats[] {
    const byNamespace = new Map<string, SettingsNamespaceStats>();
    for (const entry of this.registry.list()) {
      let stats = byNamespace.get(entry.namespace);
      if (!stats) {
        stats = { namespace: entry.namespace, keyCount: 0, versions: {} };
        byNamespace.set(entry.namespace, stats);
      }
      stats.keyCount += 1;
      stats.versions[entry.version] = (stats.versions[entry.version] ?? 0) + 1;
    }
    return [...byNamespace.values()].sort((a, b) => a.namespace.localeCompare(b.namespace));
  }

  bulkSet(
    entries: Array<{ namespace: string; key: string; value: unknown; version?: number }>,
  ): StoredSetting[] {
    for (const entry of entries) this.validate(entry.namespace, entry.value);
    return entries.map((entry) =>
      this.registry.set(entry.namespace, entry.key, entry.value, entry.version ?? 1),
    );
  }

  bulkGet(entries: Array<{ namespace: string; key: string }>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const entry of entries) {
      const stored = this.registry.get(entry.namespace, entry.key);
      out[`${entry.namespace}:${entry.key}`] = stored?.value;
    }
    return out;
  }

  delete(namespace: string, key: string): boolean {
    return this.registry.delete(namespace, key);
  }

  deleteNamespace(namespace: string): number {
    return this.registry.deleteNamespace(namespace);
  }

  private validate(namespace: string, value: unknown): void {
    const validator = this.validators.get(namespace);
    if (!validator) return;
    const error = validator(value);
    if (error) {
      throw new Error(`settings validation failed for "${namespace}": ${error}`);
    }
  }
}
