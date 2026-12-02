/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { unlink } from "node:fs/promises";

import { SessionManager, collectEntriesForBranchSummary, prepareBranchEntries, type AgentSession } from "@earendil-works/pi-coding-agent";
import { formatBranchSummaryText as formatBranchSummaryTextExport } from "../branchSummaryFormat";

import { randomUUID } from "node:crypto";
import { readFile, writeFile, open, stat, rm } from "node:fs/promises";

import { generateTraceId } from "@ninide/logging-shared";
import { lifecycleEntry, lifecycleEvent, lifecycleRevisionFromEntries, NINIDE_LIFECYCLE_CUSTOM_TYPE, type NinIDELifecycleEvent } from "@ninide/core-session/lifecycle";
import { hostReceived as hostReceivedLog, hostDispatched as hostDispatchedLog, hostFailed as hostFailedLog } from "../agentHostLog";

import { piSessionDir as _piSessionDir } from "./hostPaths";
import { type AgentHostState } from "./stateShape";
import { createDefaultAgentHostState } from "./defaultState";
import type { DeleteSessionResult } from "./bootstrap/agentHostTypes";

let state: AgentHostState = createDefaultAgentHostState();
let piSessionDir: (cwd: string) => string = (cwd) => "";
let emitPluginEvent: (type: string, payload: unknown) => void = () => undefined;
let emitRendererEvent: (channel: string, payload: unknown) => void = () => undefined;
let enqueueLifecycle: <T>(op: () => Promise<T>) => Promise<T> = async (op) => op();
let initialize: (opts?: { cwd?: string; sessionPath?: string; force?: boolean }) => Promise<void> = async () => undefined;
let rebindSession: (sessionPath: string, cwd: string) => Promise<void> = async () => undefined;
let dispose: () => Promise<void> = async () => undefined;
let lifecycleAppendQueues: Map<string, Promise<void>> = new Map();
let listAllPiSessions: <T = unknown>() => any = async () => [];
let persistedSessionPath: (id: string | undefined) => Promise<string | undefined> = async () => undefined;
let piRuntimeCoordinator: { reload: (reason: string) => Promise<void> } = { reload: async () => undefined };

export function installSessionStore(deps: {
  state: AgentHostState;
  piSessionDir: (cwd: string) => string;
  emitPluginEvent: (type: string, payload: unknown) => void;
  emitRendererEvent: (channel: string, payload: unknown) => void;
  enqueueLifecycle: <T>(op: () => Promise<T>) => Promise<T>;
  initialize: (opts?: { cwd?: string; sessionPath?: string; force?: boolean }) => Promise<void>;
  rebindSession: (sessionPath: string, cwd: string) => Promise<void>;
  dispose: () => Promise<void>;
  lifecycleAppendQueues: Map<string, Promise<void>>;
  listAllPiSessions: <T = unknown>() => any;
  persistedSessionPath: (id: string | undefined) => Promise<string | undefined>;
  piRuntimeCoordinator: { reload: (reason: string) => Promise<void> };
}): void {
  if (deps.state) state = deps.state;
  if (deps.piSessionDir) piSessionDir = deps.piSessionDir;
  if (deps.emitPluginEvent) emitPluginEvent = deps.emitPluginEvent;
  if (deps.emitRendererEvent) emitRendererEvent = deps.emitRendererEvent;
  if (deps.enqueueLifecycle) enqueueLifecycle = deps.enqueueLifecycle;
  if (deps.initialize) initialize = deps.initialize;
  if (deps.rebindSession) rebindSession = deps.rebindSession;
  if (deps.dispose) dispose = deps.dispose;
  if (deps.lifecycleAppendQueues) lifecycleAppendQueues = deps.lifecycleAppendQueues;
  listAllPiSessions = deps.listAllPiSessions as any;
  if (deps.persistedSessionPath) persistedSessionPath = deps.persistedSessionPath;
  if (deps.piRuntimeCoordinator) piRuntimeCoordinator = deps.piRuntimeCoordinator;
}
import { restoreFileSnapshots } from "./rewindSnapshot";

async function loadSession(sessionId: string, cwd: string, options?: { traceId?: string; sessionId?: string }): Promise<void> {
  const traceId = options?.traceId ?? generateTraceId();
  hostReceivedLog("agent:load-session", traceId, sessionId);
  let sessionCwd = cwd || state.cwd || "";
  try {
    const sessions = await listAllPiSessions();
    const session = sessions.find((entry: any) => entry.id === sessionId);
    if (!session) {
      const err = new Error(`Pi session not found: ${sessionId}`);
      hostFailedLog("agent:load-session", traceId, err);
      throw err;
    }
    sessionCwd = session.cwd || sessionCwd;
    await enqueueLifecycle(async () => {

      if (rebindSession) await rebindSession(session.path, sessionCwd);
      else await initialize({ cwd: sessionCwd, sessionPath: session.path });
      const entries = state.session?.sessionManager.getEntries() ?? [];
      const textOf = (content: unknown): string => {
        if (typeof content === "string") return content;
        if (!Array.isArray(content)) return "";
        return content.map((part) => part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
          ? (part as { text: string }).text
          : "").join("");
      };

      const emitContentParts = (message: { role?: string; stopReason?: string; errorMessage?: string }, content: unknown, entryId: string) => {
        if (typeof content === "string") {
          if (!content) return;
          if (message.role === "user") {
            emitRendererEvent("pi://update", { sessionId, type: "user_message_replay", content: [{ type: "text", text: content }] });
          } else if (message.role === "assistant") {
            emitRendererEvent("pi://update", { sessionId, type: "agent_message_chunk", content: [{ type: "text", text: content }] });
            if (message.stopReason !== "error") {
              emitRendererEvent("pi://complete", { sessionId, promptId: entryId, stopReason: "end_turn" });
            }
          }
          return;
        }
        if (!Array.isArray(content)) return;
        for (const part of content) {
          if (!part || typeof part !== "object") continue;
          const p = part as { type?: string; text?: unknown; thinking?: unknown; toolCall?: unknown; data?: unknown; mimeType?: unknown };
          if (p.type === "text" && typeof p.text === "string") {
            if (message.role === "user") {
              emitRendererEvent("pi://update", { sessionId, type: "user_message_replay", content: [{ type: "text", text: p.text }] });
            } else if (message.role === "assistant") {
              emitRendererEvent("pi://update", { sessionId, type: "agent_message_chunk", content: [{ type: "text", text: p.text }] });
              if (message.stopReason !== "error") {
                emitRendererEvent("pi://complete", { sessionId, promptId: entryId, stopReason: "end_turn" });
              }
            }
          } else if (p.type === "thinking" && typeof p.thinking === "string") {
            emitRendererEvent("pi://update", { sessionId, type: "agent_thought_chunk", content: [{ type: "thinking", text: p.thinking }] });
          } else if (p.type === "toolCall" && p.toolCall && typeof p.toolCall === "object") {
            emitRendererEvent("pi://update", { sessionId, type: "tool_call", toolCall: p.toolCall });
          } else if (p.type === "image") {
             
            if (message.role === "user") {
              emitRendererEvent("pi://update", { sessionId, type: "user_message_replay", content: [{ type: "image", data: p.data, mimeType: p.mimeType }] });
            } else if (message.role === "assistant") {
              emitRendererEvent("pi://update", { sessionId, type: "agent_message_chunk", content: [{ type: "image", data: p.data, mimeType: p.mimeType }] });
              if (message.stopReason !== "error") {
                emitRendererEvent("pi://complete", { sessionId, promptId: entryId, stopReason: "end_turn" });
              }
            }
          }
        }
      };
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (entry.type !== "message") continue;
        const message = entry.message as { role?: string; content?: unknown; stopReason?: string; errorMessage?: string };

        if (Array.isArray(message.content) && message.content.length > 0) {
          emitContentParts(message, message.content, entry.id);
        } else {
          const text = textOf(message.content);
          if (!text) continue;
          if (message.role === "user") {
            emitRendererEvent("pi://update", { sessionId, type: "user_message_replay", content: [{ type: "text", text }] });
          } else if (message.role === "assistant") {
            emitRendererEvent("pi://update", { sessionId, type: "agent_message_chunk", content: [{ type: "text", text }] });
            if (message.stopReason !== "error") {
              emitRendererEvent("pi://complete", { sessionId, promptId: entry.id, stopReason: "end_turn" });
            }
          }
        }

        if ((i & 31) === 31) await new Promise<void>((resolve) => setImmediate(resolve));
      }
    });
    hostDispatchedLog("agent:load-session", traceId, sessionId);
  } catch (error) {
    hostFailedLog("agent:load-session", traceId, error);
    throw error;
  }
}

function sessionInfo(sessionId: string) {
  const session = state.session;
  if (!session || session.sessionId !== sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
  const contextUsage = session.getContextUsage();
  return { sessionId, contextUsage: contextUsage ?? null, model: session.model ?? null };
}

function sessionUsage(sessionId: string) {
  const session = state.session;
  if (!session || session.sessionId !== sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
  const stats = session.getSessionStats();
  return { usage: {
    inputTokens: stats.tokens.input,
    outputTokens: stats.tokens.output,
    totalTokens: stats.tokens.total,
    cachedReadTokens: stats.tokens.cacheRead,
    numTurns: stats.userMessages,
  } };
}

function sessionFile(sessionId: string): string {
  const session = state.session;
  if (!session || session.sessionId !== sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
  const file = session.sessionManager.getSessionFile();
  if (!file) throw new Error(`Pi session has no persisted file: ${sessionId}`);
  return file;
}

async function sessionFileResult(sessionId: string): Promise<{
  ok: boolean;
  path?: string;
  sizeBytes?: number;
  error?: string;
}> {
  try {
    const filePath = sessionFile(sessionId);
    const sizeBytes = await stat(filePath).then((info) => info.size).catch(() => undefined);
    return sizeBytes === undefined ? { ok: true, path: filePath } : { ok: true, path: filePath, sizeBytes };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function rewindSession(sessionId: string, targetPromptIndex: number, mode = "conversation"): Promise<void> {
  if (!["conversation", "files", "all"].includes(mode)) throw new Error(`invalid rewind mode: ${mode}`);
  const session = state.session;
  if (!session || session.sessionId !== sessionId) throw new Error(`Pi session is not loaded: ${sessionId}`);
  if (!Number.isInteger(targetPromptIndex) || targetPromptIndex < 0) throw new Error("invalid rewind prompt index");
  const manager = session.sessionManager;
  const prompts = manager.getEntries().filter((entry) => entry.type === "message" && entry.message.role === "user");
  const target = prompts[targetPromptIndex];
  if (!target) throw new Error(`rewind point not found: ${targetPromptIndex}`);
  const restoreFiles = mode === "files" || mode === "all";
  const restoreResults = restoreFiles
    ? await restoreFileSnapshots(session.sessionId as any, target.id, (session as any).cwd)
    : { restored: 0, skipped: 0 };

  const oldLeafId = manager.getLeafId();

  let abandonedSummary: string | null = null;
  if (target.parentId && oldLeafId && oldLeafId !== target.parentId) {
    const collected = collectEntriesForBranchSummary(manager, oldLeafId, target.parentId);

    const prepared = prepareBranchEntries(collected.entries, 8_000);
    abandonedSummary = formatBranchSummaryText(prepared.messages);
  }
  if (target.parentId) {
    if (abandonedSummary) {
      manager.branchWithSummary(target.parentId, abandonedSummary, { rewoundFromPromptIndex: targetPromptIndex, source: "ninide.rewind" }, true);
    } else {
      manager.branch(target.parentId);
    }
  } else {
    manager.resetLeaf();
  }
  await piRuntimeCoordinator.reload("session-rewind");
  emitPluginEvent("session/rewound", {
    sessionId,
    targetPromptIndex,
    mode,
    filesRestored: restoreFiles,
    filesRestoredCount: restoreResults.restored,
    filesRestoreSkipped: restoreResults.skipped,
    abandonedSummary: abandonedSummary ?? undefined,
  });
}

function formatBranchSummaryText(
  messages: ReadonlyArray<{ role?: string; content?: unknown }>,
  options?: { maxTotal?: number; maxUser?: number; maxAssistant?: number },
): string | null {
  return formatBranchSummaryTextExport(messages, options);
}

async function renameSession(sessionId: string, title: string, cwd: string): Promise<void> {
  const sessions = await SessionManager.list(cwd, piSessionDir(cwd));
  const entry = sessions.find((item) => item.id === sessionId);
  if (!entry) throw new Error(`Pi session not found: ${sessionId}`);
  if (state.session?.sessionId === sessionId) state.session.sessionManager.appendSessionInfo(title);
  else {
    const manager = SessionManager.open(entry.path);
    manager.appendSessionInfo(title);
  }
  const { invalidateSessionsCache } = await import("./cache");
  invalidateSessionsCache();
}

async function deleteSession(sessionId: string, cwd: string): Promise<DeleteSessionResult> {
  const { invalidateSessionsCache } = await import("./cache");
  // A stale cached list used to make delete a silent no-op; drop it before resolving paths.
  invalidateSessionsCache();

  const candidatePaths = new Set<string>();
  try {
    if (state.session?.sessionId === sessionId) {
      const activeFile = state.session.sessionManager?.getSessionFile?.();
      if (activeFile) candidatePaths.add(activeFile);
      await dispose();
    }
    if (cwd) {
      const sessions = await SessionManager.list(cwd, piSessionDir(cwd)).catch(() => []);
      for (const item of sessions) {
        if (item.id === sessionId && item.path) candidatePaths.add(item.path);
      }
    }
    const all = await listAllPiSessions().catch(() => []);
    for (const item of all) {
      if (item.id === sessionId && item.path) candidatePaths.add(item.path);
    }

    for (const filePath of candidatePaths) {
      try {
        await unlink(filePath);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        if (code !== "ENOENT") throw error;
      }
    }
  } catch (error) {
    invalidateSessionsCache();
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  try {
    const { updateSessionMetadata } = await import("./sessionMetadata");
    await updateSessionMetadata(sessionId, (metadata) => {
      metadata.pinned = metadata.pinned.filter((id) => id !== sessionId);
      metadata.archived = metadata.archived.filter((id) => id !== sessionId);
      delete metadata.experts[sessionId];
    });
  } catch (error) {
    console.warn("[session-store] metadata cleanup failed:", error);
  }
  invalidateSessionsCache();

  try {
    const { SessionAttachmentStore } = await import("../../session/sessionAttachments");
    const { agentHome } = await import("@ninide/storage");
    const { join } = await import("node:path");
    await new SessionAttachmentStore(join(agentHome(), "ninide-attachments")).remove(sessionId);
  } catch (error) {
    console.warn("[session-store] attachment cleanup failed:", error);
  }

  // Persisted so harness reconnects and renderer event replay also observe the removal;
  // without this, historical session/created events can resurrect a deleted chat.
  emitPluginEvent("session/deleted", { sessionId, ...(cwd ? { cwd } : {}) });
  return { ok: true };
}

export {
  loadSession,
  sessionInfo,
  sessionUsage,
  sessionFile,
  sessionFileResult,
  rewindSession,
  formatBranchSummaryText,
  renameSession,
  deleteSession,
};

export type PersistedSessionHeader = {
	id: string;
	cwd?: string;
	title?: string;
	name?: string;
	timestamp?: string;
	parentSessionId?: string;
};

export type PersistedSessionInfo = PersistedSessionHeader & {
	path: string;
	created: string;
	modified: string;
	messageCount: number;
	firstMessage: string;
	allMessagesText: string;
};

async function listPersistedSessionInfos(): Promise<PersistedSessionInfo[]> {
	const sessions = await listAllPiSessions();
	const idsByPath = new Map(sessions.map((session: any) => [session.path, session.id]));
	return sessions.map((session: any) => ({
		id: session.id,
		path: session.path,
		...(session.cwd ? { cwd: session.cwd } : {}),
		...(session.name ? { name: session.name, title: session.name } : {}),
		...(session.parentSessionPath && idsByPath.get(session.parentSessionPath)
			? { parentSessionId: idsByPath.get(session.parentSessionPath) }
			: {}),
		timestamp: session.created.toISOString(),
		created: session.created.toISOString(),
		modified: session.modified.toISOString(),
		messageCount: session.messageCount,
		firstMessage: session.firstMessage,
		allMessagesText: session.allMessagesText,
	}));
}

async function listPersistedSessionHeaders(): Promise<PersistedSessionHeader[]> {
	return listPersistedSessionInfos();
}

async function readPersistedSessionHeader(sessionId: string): Promise<PersistedSessionHeader> {
	const header = (await listPersistedSessionInfos()).find((entry) => entry.id === sessionId);
	if (!header) throw new Error(`session '${sessionId}' was not found in Pi session persistence`);
	return header;
}

async function readPersistedSessionEntries(sessionId: string): Promise<unknown[]> {
	const session = (await listPersistedSessionInfos()).find((entry) => entry.id === sessionId);
	if (!session) throw new Error(`session '${sessionId}' was not found in Pi session persistence`);
	return SessionManager.open(session.path).getEntries();
}

async function readPersistedSessionRaw(sessionId: string): Promise<{ path: string; content: string; header: Record<string, unknown> } | undefined> {
	const path = await persistedSessionPath(sessionId);
	if (!path) return undefined;
	for (let attempt = 0; attempt < 3; attempt += 1) {
		let before;
		try {
			before = await stat(path);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
			throw error;
		}
		const content = await readFile(path, "utf8");
		let after;
		try {
			after = await stat(path);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
			throw error;
		}
		if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) continue;
		const firstLine = content.split(/\r?\n/u, 1)[0] ?? "";
		let parsed: unknown;
		try {
			parsed = JSON.parse(firstLine);
		} catch (error) {
			throw new Error(`corrupt Pi session header in "${path}"`, { cause: error });
		}
		if (!parsed || typeof parsed !== "object" || (parsed as { type?: unknown }).type !== "session" || (parsed as { id?: unknown }).id !== sessionId) {
			throw new Error(`corrupt Pi session header in "${path}": requested id "${sessionId}" does not match the first record`);
		}
		return { path, content, header: parsed as Record<string, unknown> };
	}
	throw new Error(`session "${sessionId}" changed while reading its Pi JSONL artifact`);
}

async function readPersistedSessionRevision(sessionId: string): Promise<{ path: string; revision: string; entryCount: number } | undefined> {
	const path = await persistedSessionPath(sessionId);
	if (!path && state.session?.sessionId === sessionId) {
		const entries = state.session.sessionManager.getEntries();
		return { path: `memory://${sessionId}`, revision: `memory:${entries.length}`, entryCount: entries.length };
	}
	if (!path) return undefined;
	for (let attempt = 0; attempt < 3; attempt += 1) {
		try {
			const before = await persistedSessionFileRevision(path);
			const entries = state.session?.sessionId === sessionId
				? state.session.sessionManager.getEntries()
				: SessionManager.open(path).getEntries();
			const after = await persistedSessionFileRevision(path);
			if (before !== after) continue;
			return { path, revision: after, entryCount: entries.length };
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
			throw error;
		}
	}
	throw new Error(`session "${sessionId}" changed while reading its Pi revision`);
}

async function persistedSessionFileRevision(path: string): Promise<string> {
	const file = await stat(path, { bigint: true });
	return [path, file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join(":");
}

const PI_SESSION_LOCK_TTL_MS = 30_000;
const PI_SESSION_LOCK_WAIT_MS = 5_000;

async function withPersistedSessionLock<T>(path: string, operation: () => Promise<T>): Promise<T> {
	const lockPath = `${path}.ninide.lock`;
	const owner = randomUUID();
	const deadline = Date.now() + PI_SESSION_LOCK_WAIT_MS;
	let handle: Awaited<ReturnType<typeof open>> | undefined;
	try {
		for (;;) {
			try {
				handle = await open(lockPath, "wx", 0o600);
				await handle.writeFile(`${JSON.stringify({ version: 1, owner, pid: process.pid, createdAt: Date.now(), expiresAt: Date.now() + PI_SESSION_LOCK_TTL_MS })}\n`, "utf8");
				break;
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
				let stale = false;
				try {
					const lock = JSON.parse(await readFile(lockPath, "utf8")) as { pid?: unknown; expiresAt?: unknown };
					if (typeof lock.pid === "number" && lock.pid !== process.pid) {
						try { process.kill(lock.pid, 0); } catch (probeError) { stale = (probeError as NodeJS.ErrnoException).code !== "EPERM"; }
					}
					if (typeof lock.expiresAt === "number" && lock.expiresAt <= Date.now() && stale) await rm(lockPath, { force: true });
				} catch {
					try {
						const metadata = await stat(lockPath);
						if (Date.now() - metadata.mtimeMs > PI_SESSION_LOCK_TTL_MS) await rm(lockPath, { force: true });
					} catch {   }
				}
				if (Date.now() >= deadline) throw new Error(`timed out acquiring Pi session lock for "${path}"`);
				await new Promise((resolveDelay) => setTimeout(resolveDelay, 5));
			}
		}
		return await operation();
	} finally {
		await handle?.close().catch(() => undefined);
		try {
			const lock = JSON.parse(await readFile(lockPath, "utf8")) as { owner?: unknown };
			if (lock.owner === owner) await rm(lockPath, { force: true });
		} catch {   }
	}
}

async function appendPersistedSessionEntries(
	sessionId: string,
	entries: Array<{ customType: string; data: unknown }>,
	options: { expectedRevision?: number; expectedSourceRevision?: string; allowPreparation?: boolean } = {},
): Promise<{ entryIds: string[]; sourceRevision: string; entryCount: number }> {
	const path = await persistedSessionPath(sessionId);
	if (!path && state.session?.sessionId === sessionId) {
		const manager = state.session.sessionManager;
		const beforeCount = manager.getEntries().length;
		const beforeRevision = `memory:${beforeCount}`;
		if (options.expectedSourceRevision !== undefined && options.expectedSourceRevision !== beforeRevision) {
			throw Object.assign(new Error(`source revision conflict for session "${sessionId}"`), {
				code: "revision-conflict",
				expectedSourceRevision: options.expectedSourceRevision,
				actualSourceRevision: beforeRevision,
			});
		}
		if (options.expectedRevision !== undefined && options.expectedRevision !== beforeCount) {
			throw Object.assign(new Error(`revision conflict for session "${sessionId}"`), {
				code: "revision-conflict",
				expectedRevision: options.expectedRevision,
				actualRevision: beforeCount,
			});
		}
		const entryIds = entries.map((entry) => manager.appendCustomEntry(entry.customType, entry.data));
		return { entryIds, sourceRevision: `memory:${manager.getEntries().length}`, entryCount: manager.getEntries().length };
	}
	if (!path) throw new Error(`session '${sessionId}' was not found in Pi session persistence`);
	return withPersistedSessionLock(path, async () => {
		if (!options.allowPreparation) {
			try {
				const lease = JSON.parse(await readFile(`${path}.ninide-preparation.lease`, "utf8")) as { expiresAt?: unknown };
				if (typeof lease.expiresAt !== "number" || lease.expiresAt > Date.now()) throw Object.assign(new Error(`session "${sessionId}" has an active preparation`), { code: "preparation-conflict", sessionId });
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT" && (error as { code?: string }).code !== "preparation-conflict") throw error;
				if ((error as { code?: string }).code === "preparation-conflict") throw error;
			}
		}
		const manager = state.session?.sessionId === sessionId ? state.session.sessionManager : SessionManager.open(path);
		const beforeRevision = await persistedSessionFileRevision(path);
		const beforeCount = manager.getEntries().length;
		if (options.expectedSourceRevision !== undefined && options.expectedSourceRevision !== beforeRevision) {
			throw Object.assign(new Error(`source revision conflict for session "${sessionId}"`), {
				code: "revision-conflict",
				expectedSourceRevision: options.expectedSourceRevision,
				actualSourceRevision: beforeRevision,
				expectedRevision: options.expectedRevision,
				actualRevision: beforeCount,
			});
		}
		if (options.expectedRevision !== undefined && options.expectedRevision !== beforeCount) {
			throw Object.assign(new Error(`revision conflict for session "${sessionId}"`), {
				code: "revision-conflict",
				expectedRevision: options.expectedRevision,
				actualRevision: beforeCount,
			});
		}
		const entryIds = entries.map((entry) => manager.appendCustomEntry(entry.customType, entry.data));
		return { entryIds, sourceRevision: await persistedSessionFileRevision(path), entryCount: manager.getEntries().length };
	});
}

async function appendPersistedSessionEntry(sessionId: string, customType: string, data: unknown): Promise<string> {
	if (state.session?.sessionId === sessionId) return state.session.sessionManager.appendCustomEntry(customType, data);
	const session = (await listPersistedSessionInfos()).find((entry) => entry.id === sessionId);
	if (!session) throw new Error(`session '${sessionId}' was not found in Pi session persistence`);
	return SessionManager.open(session.path).appendCustomEntry(customType, data);
}

async function appendLifecycleSessionEntry(sessionId: string, event: NinIDELifecycleEvent): Promise<string> {
  const append = async (): Promise<string> => {
    const appendTo = (manager: SessionManager): string => {
      const revision = lifecycleRevisionFromEntries(manager.getEntries()) + 1;
      return manager.appendCustomEntry(NINIDE_LIFECYCLE_CUSTOM_TYPE, lifecycleEntry(lifecycleEvent({ ...event, revision })));
    };
    if (state.session?.sessionId === sessionId) return appendTo(state.session.sessionManager);
    const session = (await listPersistedSessionInfos()).find((entry) => entry.id === sessionId);
    if (!session) throw new Error(`session '${sessionId}' was not found in Pi session persistence`);
    return appendTo(SessionManager.open(session.path));
  };
  const previous = lifecycleAppendQueues.get(sessionId) ?? Promise.resolve();
  const queued = previous.catch(() => undefined).then(append);
  const marker = queued.then(() => undefined, () => undefined);
  lifecycleAppendQueues.set(sessionId, marker);
  try {
    return await queued;
  } finally {
    if (lifecycleAppendQueues.get(sessionId) === marker) lifecycleAppendQueues.delete(sessionId);
  }
}

async function createPersistedSession(meta: { id: string; cwd?: string; parentSession?: string }): Promise<{ sessionId: string; sessionFile?: string; cwd: string }> {
	const cwd = meta.cwd ?? state.cwd ?? process.cwd();
	const manager = SessionManager.create(cwd, piSessionDir(cwd), {
		id: meta.id,
		...(meta.parentSession ? { parentSession: meta.parentSession } : {}),
	});
	return {
		sessionId: manager.getSessionId(),
		cwd,
		...(manager.getSessionFile() ? { sessionFile: manager.getSessionFile() } : {}),
	};
}

async function persistPiSessionHeader(session: AgentSession): Promise<void> {
  const manager = session.sessionManager;
  const sessionFile = manager.getSessionFile();
  const header = manager.getHeader();
  if (!sessionFile || !header) return;
  let existingHeader: Awaited<ReturnType<typeof stat>> | undefined;
  try {
    existingHeader = await stat(sessionFile);
  } catch {
    existingHeader = undefined;
  }
  if (existingHeader) return;
  try {
    await writeFile(sessionFile, `${JSON.stringify(header)}\n`, "utf8");
  } catch (error) {
    console.warn("[ninide] failed to persist Pi session header", error);
    return;
  }
  (manager as unknown as { flushed: boolean }).flushed = true;
}

export {
  listPersistedSessionInfos,
  listPersistedSessionHeaders,
  readPersistedSessionHeader,
  readPersistedSessionEntries,
  readPersistedSessionRaw,
  readPersistedSessionRevision,
  persistedSessionFileRevision,
  withPersistedSessionLock,
  appendPersistedSessionEntries,
  appendPersistedSessionEntry,
  appendLifecycleSessionEntry,
  createPersistedSession,
  persistPiSessionHeader,
};
