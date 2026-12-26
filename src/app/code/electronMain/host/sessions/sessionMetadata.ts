/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { agentHome } from "@app/storage";
import { readdir, open } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { SessionMetadataStore, type SessionMetadataSnapshot } from "./sessionMetadataStore";

import { cachedListSessions, invalidateSessionsCache } from "../../../../platform/agent/node/host/core/cache";
import { createDefaultAgentHostState } from "../../../../platform/agent/node/host/core/defaultState";
import { type AgentHostState } from "../../../../platform/agent/node/host/core/stateShape";

let state: AgentHostState = createDefaultAgentHostState();
let ninsorAgentHome: () => string = () => agentHome();
let ninsorAgentSessionDir: (cwd: string) => string = (cwd) => "";
let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;
let listAllNinsorSessions: <T = unknown>() => any = async () => [];
let workspaceRegistry: () => unknown = () => undefined;
let metadataStore = new SessionMetadataStore();

export function installSessionMetadata(deps: {
  state: AgentHostState;
  ninsorAgentHome: () => string;
  ninsorAgentSessionDir: (cwd: string) => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  listAllNinsorSessions: () => Promise<unknown>;
  workspaceRegistry: () => unknown;
}): void {
  if (deps.state) state = deps.state;
  if (deps.ninsorAgentHome) ninsorAgentHome = deps.ninsorAgentHome;
  if (deps.ninsorAgentSessionDir) ninsorAgentSessionDir = deps.ninsorAgentSessionDir;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  listAllNinsorSessions = deps.listAllNinsorSessions as any;
  if (deps.workspaceRegistry) workspaceRegistry = deps.workspaceRegistry;
  metadataStore = new SessionMetadataStore({
    databasePath: join(deps.ninsorAgentHome(), "app.sqlite"),
    legacyJsonPath: join(deps.ninsorAgentHome(), "app-state.json"),
  });
}

export interface SessionHeaderSummary {
  path: string;
  id: string;
  cwd: string;
  name?: string;
  parentSessionPath?: string;
  created: Date;
  modified: Date;
  messageCount: number;
  firstMessage: string;
}

const PEEK_MAX_BYTES = 4 * 1024 * 1024;  
const PEEK_HEAD_BYTES = 2 * 1024 * 1024;  
const PEEK_TAIL_BYTES = 64 * 1024;  
const SUBAGENT_PEEK_BYTES = 256 * 1024;  
const SCAN_CONCURRENCY = 10;  

export async function peekSessionHeader(filePath: string): Promise<SessionHeaderSummary | null> {
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(filePath, "r");
    const fileStat = await fh.stat();
    const size = fileStat.size;
    const mtime = fileStat.mtime;
    if (size === 0) return null;

    let text: string;
    let truncated = false;
    if (size <= PEEK_MAX_BYTES) {
      const buf = Buffer.alloc(size);
      await fh.read(buf, 0, size, 0);
      text = buf.toString("utf8");
    } else {
      truncated = true;
      const headBuf = Buffer.alloc(PEEK_HEAD_BYTES);
      await fh.read(headBuf, 0, PEEK_HEAD_BYTES, 0);
      const tailBuf = Buffer.alloc(PEEK_TAIL_BYTES);
      await fh.read(tailBuf, 0, PEEK_TAIL_BYTES, size - PEEK_TAIL_BYTES);
       
      text = headBuf.toString("utf8") + "\n" + tailBuf.toString("utf8");
    }
    return parseHeaderText(text, filePath, mtime, truncated);
  } catch {
    return null;
  } finally {
    if (fh) await fh.close().catch(() => undefined);
  }
}

function parseHeaderText(text: string, filePath: string, mtime: Date, truncated: boolean): SessionHeaderSummary | null {
  let header: { type?: string; id?: string; cwd?: string; parentSession?: string; timestamp?: string } | null = null;
  let name: string | undefined;
  let firstMessage = "";
  let messageCount = 0;
  let lineStart = 0;

  while (lineStart <= text.length) {
    const nl = text.indexOf("\n", lineStart);
    const lineEnd = nl === -1 ? text.length : nl;
    let line = text.slice(lineStart, lineEnd);
    if (line.endsWith("\r")) line = line.slice(0, -1);

    if (line.length > 0) {
      if (!header) {
        try {
          const parsed = JSON.parse(line);
          if (parsed.type !== "session") return null;
          header = parsed;
        } catch {
          return null;
        }
      } else {
         
        if (line.indexOf("session_info") !== -1) {
          try {
            const entry = JSON.parse(line);
            if (entry && entry.type === "session_info") {
              const raw = typeof entry.name === "string" ? entry.name.trim() : "";
              if (raw) name = raw;
            }
          } catch {
             
          }
        } else if (line.indexOf('"type":"message"') !== -1 || line.indexOf('"type": "message"') !== -1) {
          messageCount += 1;
          if (!firstMessage && (line.indexOf('"role":"user"') !== -1 || line.indexOf('"role": "user"') !== -1)) {
            try {
              const entry = JSON.parse(line);
              const text2 = extractFirstUserText(entry?.message);
              if (text2) firstMessage = text2;
            } catch {
               
            }
          }
        }
      }
    }

    if (nl === -1) break;
    lineStart = nl + 1;
  }

  if (!header || !header.id) return null;

  const headerTs = typeof header.timestamp === "string" ? new Date(header.timestamp).getTime() : NaN;
  const created = Number.isNaN(headerTs) ? mtime : new Date(headerTs);

  return {
    path: filePath,
    id: header.id,
    cwd: typeof header.cwd === "string" ? header.cwd : "",
    name,
    parentSessionPath: header.parentSession,
    created,
    modified: mtime,

    messageCount: truncated && messageCount === 0 ? 1 : messageCount,
    firstMessage: firstMessage || "(no messages)",
  };
}

function extractFirstUserText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const m = message as { role?: unknown; content?: unknown };
  if (typeof m.role !== "string") return "";
  const content = m.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (block && typeof block === "object" && (block as { type?: unknown }).type === "text") {
      const t = (block as { text?: unknown }).text;
      if (typeof t === "string") parts.push(t);
    }
  }
  return parts.join(" ");
}

export async function peekSubagentMode(filePath: string): Promise<"one-shot" | "continuable"> {
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(filePath, "r");
    const fileStat = await fh.stat();
    const size = fileStat.size;
    if (size === 0) return "one-shot";

    const peekSize = Math.min(size, SUBAGENT_PEEK_BYTES);
    const buf = Buffer.alloc(peekSize);
    await fh.read(buf, 0, peekSize, 0);
    const text = buf.toString("utf8");

    const markerIdx = text.indexOf("app/subagent");
    if (markerIdx === -1) return "one-shot";

    const openIdx = text.lastIndexOf("{", markerIdx);
    if (openIdx === -1) return "one-shot";
    const lineStart = text.lastIndexOf("\n", openIdx) + 1;
    const nlIdx = text.indexOf("\n", markerIdx);
    const lineEnd = nlIdx === -1 ? text.length : nlIdx;
    const line = text.slice(lineStart, lineEnd);

    try {
      const entry = JSON.parse(line);
      if (entry && entry.type === "custom" && entry.customType === "app/subagent") {
        const data = entry.data && typeof entry.data === "object" ? entry.data : null;
        return data && data.mode === "continuable" ? "continuable" : "one-shot";
      }
    } catch {
       
    }
    return "one-shot";
  } catch {
    return "one-shot";
  } finally {
    if (fh) await fh.close().catch(() => undefined);
  }
}

export async function scanSessionDir(dir: string): Promise<SessionHeaderSummary[]> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
    .map((entry) => join(dir, entry.name));

  if (files.length === 0) return [];
  const results: (SessionHeaderSummary | null)[] = new Array(files.length).fill(null);
  const inFlight = new Set<Promise<void>>();
  let nextIndex = 0;

  const startNext = (): void => {
    const index = nextIndex++;
    if (index >= files.length) return;
    const file = files[index];
    const task = peekSessionHeader(file)
      .then((info) => {
        results[index] = info;
      })
      .catch(() => {
        results[index] = null;
      })
      .finally(() => {
        inFlight.delete(task);
      });
    inFlight.add(task);
  };

  while (nextIndex < files.length || inFlight.size > 0) {
    while (nextIndex < files.length && inFlight.size < SCAN_CONCURRENCY) {
      startNext();
    }
    if (inFlight.size > 0) {
      await Promise.race(inFlight);
    }
  }
  return results.filter((entry): entry is SessionHeaderSummary => entry !== null);
}

export async function listSessions(cwd: string) {
  return cachedListSessions(cwd, () => loadSessionsImpl(cwd));
}

async function loadSessionsImpl(cwd: string) {
  const metadata = await metadataStore.snapshot();
  const pinned = new Set(metadata.pinned);
  const archived = new Set(metadata.archived);
  const registryArchived = new Set((state.context?.get("workspaceRegistry") as { archivedSessionIds?: readonly string[] } | undefined)?.archivedSessionIds ?? []);
  const scopedSessions = await scanSessionDir(ninsorAgentSessionDir(cwd));
  const allSessions = await listAllNinsorSessions();
  const sessions = [...new Map([
    ...scopedSessions,
    ...allSessions.filter((entry: any) => resolve(entry.cwd ?? cwd) === resolve(cwd)),
  ].map((entry: any) => [entry.path, entry])).values()];
  const idsByPath = new Map(allSessions.map((entry: any) => [entry.path, entry.id]));
  const childModes = new Map<string, "one-shot" | "continuable">();
  for (const entry of allSessions) {
    if (!entry.parentSessionPath) continue;

    const mode = await peekSubagentMode(entry.path);
    childModes.set(entry.id, mode);
  }

  return sessions.filter((entry: any) => !registryArchived.has(entry.id))
    .filter((entry: any) => entry.messageCount > 0)
    .map((entry: any) => {
    const expert = metadata.experts[entry.id];
    const explicitName = entry.name && entry.name !== "App" ? entry.name : undefined;
    const stripInlineThink = (raw: string): string =>
      raw
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/<think>[\s\S]*/gi, "")
        .replace(/\s+/g, " ")
        .trim();
    const cleanedFirst = stripInlineThink(entry.firstMessage || "");
    const usableFirst = cleanedFirst && cleanedFirst !== "(no messages)" ? cleanedFirst : "";
    const provisionalTitle =
      usableFirst.length <= 64 ? usableFirst : `${usableFirst.slice(0, 61).trimEnd()}...`;
    return {
      sessionId: entry.id,
      title: explicitName ?? (usableFirst ? provisionalTitle : "New Chat"),
      updatedAt: entry.modified.toISOString(),
      cwd: entry.cwd || cwd,
      pinned: pinned.has(entry.id),
      archived: archived.has(entry.id),
      ...(expert ? { expertId: expert.expertId, expertName: expert.expertName, ...(expert.avatarLocal ? { expertAvatar: expert.avatarLocal } : {}) } : {}),
      ...(entry.parentSessionPath && idsByPath.get(entry.parentSessionPath)
        ? { parentSessionId: idsByPath.get(entry.parentSessionPath), origin: "subagent" as const, subagentMode: childModes.get(entry.id) ?? "one-shot" as const }
        : {}),
    };
  }).sort((a, b) => {

    const archivedRank = Number(!!a.archived) - Number(!!b.archived);
    if (archivedRank !== 0) return archivedRank;
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return String(b.updatedAt).localeCompare(String(a.updatedAt));
  });
}

async function updateSessionMetadata(
  sessionId: string,
  update: (metadata: SessionMetadataSnapshot) => void,
): Promise<void> {
  await metadataStore.updateMetadata(update);
  if (state.session?.sessionId === sessionId) {
    emitPluginEvent("session/metadata-updated", { sessionId });
  }

  invalidateSessionsCache();
}

async function clearSessionMetadata(): Promise<void> {
  await metadataStore.clearAll();
  emitPluginEvent("session/metadata-cleared", {});
  invalidateSessionsCache();
}

async function ensureKnownSessionId(sessionId: string): Promise<void> {
  if (state.session?.sessionId === sessionId) return;
  let sessions = await listAllNinsorSessions();
  if (sessions.some((entry: { id?: string }) => entry.id === sessionId)) return;
  invalidateSessionsCache();
  sessions = await listAllNinsorSessions();
  if (!sessions.some((entry: { id?: string }) => entry.id === sessionId)) {
    throw new Error(`Pi session not found: ${sessionId}`);
  }
}

async function setSessionArchived(sessionId: string, archived: boolean): Promise<boolean> {
  await ensureKnownSessionId(sessionId);
  await updateSessionMetadata(sessionId, (metadata) => {
    metadata.archived = metadata.archived.filter((id: string) => id !== sessionId);
    if (archived) metadata.archived.push(sessionId);
  });
  const registry: any = workspaceRegistry();
  if (registry) await registry.archiveSession(sessionId, archived);
  return archived;
}

async function setAllArchived(archived: boolean): Promise<{ updated: number }> {
  const sessions = await listAllNinsorSessions();
  const knownIds = new Set<string>(sessions.map((entry: any) => entry.id));
  const result = { updated: 0 };
  await updateSessionMetadata("__bulk__", (metadata) => {
    const beforeSet = new Set(metadata.archived);
    if (archived) {
       
      let updated = 0;
      for (const id of knownIds) if (!beforeSet.has(id)) updated += 1;
      result.updated = updated;
      metadata.archived = Array.from(new Set([...beforeSet, ...Array.from(knownIds)]));
    } else {
       
      let updated = 0;
      for (const id of beforeSet) if (knownIds.has(id)) updated += 1;
      result.updated = updated;
      metadata.archived = [];
    }
  });
  const registry: any = workspaceRegistry();
  if (registry) {
    for (const id of Array.from(knownIds)) {
      try { await registry.archiveSession(id, archived); } catch {   }
    }
  }
  return result;
}

async function setSessionExpert(sessionId: string, expert: { expertId: string; expertName: string; avatarLocal?: string } | null): Promise<void> {
  await ensureKnownSessionId(sessionId);
  await updateSessionMetadata(sessionId, (metadata) => {
    if (expert) metadata.experts[sessionId] = expert;
    else delete metadata.experts[sessionId];
  });
}

export {
  updateSessionMetadata,
  clearSessionMetadata,
  setSessionArchived,
  setAllArchived,
  setSessionExpert,
};

export async function setSessionPinned(sessionId: string, pinned: boolean): Promise<boolean> {
  await ensureKnownSessionId(sessionId);
  await updateSessionMetadata(sessionId, (metadata) => {
    metadata.pinned = metadata.pinned.filter((id: string) => id !== sessionId);
    if (pinned) metadata.pinned.push(sessionId);
  });
  return pinned;
}
