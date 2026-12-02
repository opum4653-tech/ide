/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CAPABILITY_TO_PLUGIN_ID as AUTHORITY_CAPABILITY_TO_PLUGIN_ID,
  pluginIdForCapability as authorityPluginIdForCapability,
} from "./capabilityOwnership";

export type PassthroughSource = "opted-in" | "installed";

export interface PassthroughRecord {
  source: PassthroughSource;
  adapter: string;
  recordedAt: number;
}

export class PassthroughRegistry {
  private readonly registry = new Map<string, PassthroughRecord>();

  record(capability: string, source: PassthroughSource, adapter: string): void {
    this.registry.set(capability, { source, adapter, recordedAt: Date.now() });
  }

  isPassthroughed(capability: string): boolean {
    return this.registry.has(capability);
  }

  get(capability: string): PassthroughRecord | undefined {
    return this.registry.get(capability);
  }

  list(): readonly { capability: string; source: PassthroughSource; adapter: string }[] {
    return Array.from(this.registry.entries()).map(([capability, info]) => ({
      capability,
      source: info.source,
      adapter: info.adapter,
    }));
  }

  clear(): void {
    this.registry.clear();
  }

  get size(): number {
    return this.registry.size;
  }
}

const defaultRegistry = new PassthroughRegistry();

export function recordPassthrough(capability: string, source: PassthroughSource, adapter: string): void {
  defaultRegistry.record(capability, source, adapter);
}

export function isPassthroughed(capability: string): boolean {
  return defaultRegistry.isPassthroughed(capability);
}

export function getPassthroughInfo(capability: string): PassthroughRecord | undefined {
  return defaultRegistry.get(capability);
}

export function listPassthroughed(): readonly { capability: string; source: PassthroughSource; adapter: string }[] {
  return defaultRegistry.list();
}

export function clearPassthroughRegistry(): void {
  defaultRegistry.clear();
}

export const CAPABILITY_TO_PLUGIN_ID: ReadonlyMap<string, string> = AUTHORITY_CAPABILITY_TO_PLUGIN_ID;

export function pluginIdForCapability(capability: string): string | undefined {
  return authorityPluginIdForCapability(capability);
}
