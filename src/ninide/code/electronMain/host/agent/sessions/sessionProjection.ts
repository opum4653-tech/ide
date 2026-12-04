/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type SessionEventRecord } from "../../../session/sessionEventLog";

let pluginEventsImpl: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) => SessionEventRecord[] = () => [];
let listPersistedSessionInfosImpl: () => Promise<Array<{ id: string }>> = async () => [];
let readPersistedSessionHeaderImpl: (sessionId: string) => Promise<{ title?: string; name?: string }> = async () => ({});

export interface InstallSessionProjectionDeps {
   
  pluginEvents: (query?: { sessionId?: string; sinceSequence?: number; limit?: number }) => SessionEventRecord[];
   
  listPersistedSessionInfos: () => Promise<Array<{ id: string }>>;
   
  readPersistedSessionHeader: (sessionId: string) => Promise<{ title?: string; name?: string }>;
}

export function installSessionProjection(deps: InstallSessionProjectionDeps): void {

  if (deps.pluginEvents) pluginEventsImpl = deps.pluginEvents;
  if (deps.listPersistedSessionInfos) listPersistedSessionInfosImpl = deps.listPersistedSessionInfos;
  if (deps.readPersistedSessionHeader) readPersistedSessionHeaderImpl = deps.readPersistedSessionHeader;
}

export function __resetSessionProjectionForTest(): void {
  pluginEventsImpl = () => [];
  listPersistedSessionInfosImpl = async () => [];
  readPersistedSessionHeaderImpl = async () => ({});
}

export async function sessionBaselines(): Promise<Array<{ sessionId: string; lastSeq: number }>> {
  const latest = new Map<string, number>();
  for (const event of pluginEventsImpl()) {
    if (!event.sessionId) continue;
    latest.set(event.sessionId, Math.max(latest.get(event.sessionId) ?? 0, event.sessionSequence ?? event.sequence));
  }
  try {
    for (const session of await listPersistedSessionInfosImpl()) {
      latest.set(session.id, latest.get(session.id) ?? -1);
    }
  } catch {
     
  }
  return [...latest.entries()].map(([sessionId, lastSeq]) => ({ sessionId, lastSeq }));
}

export async function sessionProjectionBaseline(
  sessionId: string,
): Promise<{ asOfSeq: number; values: Readonly<Record<string, unknown>> }> {
  const rows = pluginEventsImpl({ sessionId, limit: 2000 });
  const values = new Map<string, { value: unknown; sequence: number }>();
  let asOfSeq = -1;
  for (const row of rows) {
    const sequence = row.sessionSequence ?? row.sequence;
    asOfSeq = Math.max(asOfSeq, sequence);
    if (row.type !== "session/projection" || !row.payload || typeof row.payload !== "object") continue;
    const payload = row.payload as { key?: unknown; value?: unknown };
    if (typeof payload.key !== "string") continue;
    const previous = values.get(payload.key);
    if (!previous || sequence > previous.sequence) values.set(payload.key, { value: payload.value, sequence });
  }
  try {
    const header = await readPersistedSessionHeaderImpl(sessionId);
    if ((header.title || header.name) && !values.has("title")) values.set("title", { value: header.title ?? header.name, sequence: asOfSeq });
  } catch {
     
  }
  return { asOfSeq, values: Object.fromEntries([...values].map(([key, row]) => [key, row.value])) };
}
