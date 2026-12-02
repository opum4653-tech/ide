/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";

export const NINIDE_LIFECYCLE_CUSTOM_TYPE = "ninide/lifecycle";

export type NinIDELifecycleOperation = "agent-setup" | "agent-lease" | "rpc";
export type NinIDELifecyclePhase =
  | "begin"
  | "commit"
  | "rollback"
  | "renew"
  | "release"
  | "intent"
  | "claim"
  | "resolve"
  | "uncertain";

export type NinIDELifecycleEvent = {
  version: 1;
  operation: NinIDELifecycleOperation;
  phase: NinIDELifecyclePhase;
  revision: number;
  timestamp: number;
  agentId?: string;
  sessionId?: string;
  caller?: string;
  authority?: "trusted-host" | "loopback";
  owner?: string;
  leaseTokenHash?: string;
  rpcId?: string;
  fingerprint?: string;
  claimHash?: string;
  method?: string;
  status?: string;
  reason?: string;
  recoveredRevision?: number;
};

export function hashLifecycleSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function lifecycleEvent(
  event: Omit<NinIDELifecycleEvent, "version" | "timestamp"> & { timestamp?: number },
): NinIDELifecycleEvent {
  return {
    version: 1,
    timestamp: event.timestamp ?? Date.now(),
    ...event,
  };
}

export function lifecycleEntry(event: NinIDELifecycleEvent): { version: 1; event: NinIDELifecycleEvent } {
  return { version: 1, event };
}

export function lifecycleRevisionFromEntries(entries: readonly unknown[]): number {
  let revision = 0;
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || (entry as { type?: unknown }).type !== "custom") continue;
    const custom = entry as { customType?: unknown; data?: unknown };
    if (custom.customType !== NINIDE_LIFECYCLE_CUSTOM_TYPE || !custom.data || typeof custom.data !== "object") continue;
    const event = (custom.data as { event?: unknown }).event;
    if (!event || typeof event !== "object") continue;
    const candidate = (event as { revision?: unknown }).revision;
    if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate > revision) revision = candidate;
  }
  return revision;
}
