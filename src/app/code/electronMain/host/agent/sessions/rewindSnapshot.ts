/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, statSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { closeStorage, openStorage, RewindBlobStore, type OpenStorageResult } from "@app/storage";

import { peekBrainStorage } from "../brain/runtimeStore";
import { piHome, defaultAgentWorkspaceDir } from "../mainAgent/core/hostPaths";
import { type AgentHostState } from "../mainAgent/core/stateShape";

interface FileSnapshot {
  toolCallId: string;
  promptId: string | null;
  tool: "write" | "edit" | string;
  path: string;
  exists: boolean;
  content: string | null;
  capturedAt: number;
}

export interface FileDecisionRecord {
  path: string;
  action: "keep" | "undo";
  toolCallIds: string[];
  decidedAt: number;
}

export interface KeepFileInput {
  filePath: string;
  toolCallIds?: readonly string[];
}

export interface SessionFileDecisionsResponse {
  decisions: FileDecisionRecord[];
  snapshotPaths: string[];
}

interface RewindSnapshotFile {
  sessions: Record<string, Record<string, FileSnapshot[]>>;
  decisions?: Record<string, Record<string, FileDecisionRecord>>;
}

let rewindSnapshotCache: RewindSnapshotFile | null = null;
let rewindBlobStoreOverride: RewindBlobStore | null = null;
let localRewindDbPath: string | null = null;
let localRewindOpened: OpenStorageResult | null = null;
let localRewindStore: RewindBlobStore | null = null;
const migratedLegacyPaths = new Set<string>();

async function legacyRewindSnapshotPath(): Promise<string> {
  return join(piHome(), "app-rewind-snapshots.json");
}

function defaultRewindSqlitePath(): string {
  return join(piHome(), "app.sqlite");
}

export function setRewindBlobStoreForTests(store: RewindBlobStore | null): void {
  rewindBlobStoreOverride = store;
  rewindSnapshotCache = null;
}

export async function disposeRewindBlobStoreForTests(): Promise<void> {
  rewindSnapshotCache = null;
  const toClose = localRewindOpened;
  localRewindOpened = null;
  localRewindStore = null;
  localRewindDbPath = null;
  if (toClose) {
    await closeStorage(toClose);
  }
}

async function resolveRewindBlobStore(): Promise<RewindBlobStore> {
  if (rewindBlobStoreOverride) return rewindBlobStoreOverride;
  const brainBundle = peekBrainStorage();
  if (brainBundle?.rewindBlobs) return brainBundle.rewindBlobs;

  const targetPath = defaultRewindSqlitePath();
  if (localRewindStore && localRewindDbPath === targetPath) {
    return localRewindStore;
  }
  if (localRewindOpened) {
    await closeStorage(localRewindOpened);
    localRewindOpened = null;
    localRewindStore = null;
  }
  const opened = await openStorage({ filePath: targetPath, appVersion: "app-rewind" });
  localRewindOpened = opened;
  localRewindDbPath = targetPath;
  localRewindStore = new RewindBlobStore(opened.driver);
  return localRewindStore;
}

function toSnapshotPathKey(filePath: string): string {
  const normalized = resolve(filePath);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function sameSnapshotPath(a: string, b: string): boolean {
  return toSnapshotPathKey(a) === toSnapshotPathKey(b);
}

function mergeUniqueIds(existing: readonly string[] = [], incoming: readonly string[] = []): string[] {
  const seen = new Set<string>(existing);
  for (const id of incoming) {
    if (id) seen.add(id);
  }
  return [...seen];
}

function recordSessionDecision(
  snapshot: RewindSnapshotFile,
  sessionId: string,
  absPath: string,
  action: "keep" | "undo",
  toolCallIds: readonly string[] = [],
): void {
  const decisions = (snapshot.decisions ??= {});
  const byPath = (decisions[sessionId] ??= {});
  const key = toSnapshotPathKey(absPath);
  const prev = byPath[key];
  byPath[key] = {
    path: resolve(absPath),
    action,
    toolCallIds: mergeUniqueIds(prev?.toolCallIds, toolCallIds),
    decidedAt: Date.now(),
  };
}

async function importLegacyJsonIfPresent(store: RewindBlobStore): Promise<void> {
  const legacyPath = await legacyRewindSnapshotPath();
  if (migratedLegacyPaths.has(legacyPath)) return;
  migratedLegacyPaths.add(legacyPath);
  let raw: string;
  try {
    raw = await readFile(legacyPath, "utf8");
  } catch {
    return;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<RewindSnapshotFile>;
    const legacySessions = parsed.sessions ?? {};
    const legacyDecisions = parsed.decisions ?? {};
    const sids = new Set([...Object.keys(legacySessions), ...Object.keys(legacyDecisions)]);
    for (const sid of sids) {
      await syncSingleSessionToStore(
        store,
        sid,
        legacySessions[sid] ?? {},
        legacyDecisions[sid] ?? {},
      );
    }
    await rename(legacyPath, `${legacyPath}.migrated`).catch(() => undefined);
  } catch {
    // Ignore corrupt legacy JSON cleanly without breaking SQLite rewind
  }
}

async function syncSingleSessionToStore(
  store: RewindBlobStore,
  sessionId: string,
  sessionMap: Record<string, FileSnapshot[]>,
  decisionMap: Record<string, FileDecisionRecord>,
): Promise<void> {
  const promptInput: Record<
    string,
    Array<{
      toolCallId: string;
      toolName: string;
      pathKey: string;
      filePath: string;
      exists: boolean;
      content: string | null;
      capturedAt: number;
    }>
  > = {};
  for (const [promptId, list] of Object.entries(sessionMap)) {
    promptInput[promptId] = list.map((entry) => ({
      toolCallId: entry.toolCallId,
      toolName: entry.tool,
      pathKey: toSnapshotPathKey(entry.path),
      filePath: entry.path,
      exists: entry.exists,
      content: entry.content,
      capturedAt: entry.capturedAt,
    }));
  }

  const decisionInput: Record<
    string,
    {
      pathKey: string;
      filePath: string;
      action: "keep" | "undo";
      toolCallIds: string[];
      decidedAt: number;
    }
  > = {};
  for (const [key, dec] of Object.entries(decisionMap)) {
    decisionInput[key] = {
      pathKey: key,
      filePath: dec.path,
      action: dec.action,
      toolCallIds: dec.toolCallIds,
      decidedAt: dec.decidedAt,
    };
  }

  await store.syncSessionState(sessionId, promptInput, decisionInput);
}

async function loadRewindSnapshots(): Promise<RewindSnapshotFile> {
  const store = await resolveRewindBlobStore();
  await importLegacyJsonIfPresent(store);
  const sessions: Record<string, Record<string, FileSnapshot[]>> = {};
  const decisions: Record<string, Record<string, FileDecisionRecord>> = {};

  for (const sid of store.listAllSessionIds()) {
    const entries = store.listTurnEntries(sid);
    if (entries.length > 0) {
      const byPrompt: Record<string, FileSnapshot[]> = {};
      for (const e of entries) {
        const promptKey = e.promptId ?? "";
        (byPrompt[promptKey] ??= []).push({
          toolCallId: e.toolCallId,
          promptId: e.promptId ? e.promptId : null,
          tool: e.toolName,
          path: e.filePath,
          exists: e.exists,
          content: e.content,
          capturedAt: e.capturedAt,
        });
      }
      sessions[sid] = byPrompt;
    }

    const decs = store.listDecisions(sid);
    if (decs.length > 0) {
      const byPath: Record<string, FileDecisionRecord> = {};
      for (const d of decs) {
        byPath[d.pathKey] = {
          path: d.filePath,
          action: d.action,
          toolCallIds: d.toolCallIds,
          decidedAt: d.decidedAt,
        };
      }
      decisions[sid] = byPath;
    }
  }

  rewindSnapshotCache = { sessions, decisions };
  return rewindSnapshotCache;
}

async function persistRewindSnapshots(dirtySessionIds?: readonly string[]): Promise<void> {
  const store = await resolveRewindBlobStore();
  const snapshot = rewindSnapshotCache ?? { sessions: {}, decisions: {} };
  const sids = dirtySessionIds && dirtySessionIds.length > 0
    ? [...new Set(dirtySessionIds)]
    : [...new Set([...Object.keys(snapshot.sessions), ...Object.keys(snapshot.decisions ?? {})])];

  for (const sid of sids) {
    const sessionMap = snapshot.sessions[sid];
    const decisionMap = snapshot.decisions?.[sid];
    if (!sessionMap && !decisionMap) {
      await store.clearSession(sid);
    } else {
      await syncSingleSessionToStore(store, sid, sessionMap ?? {}, decisionMap ?? {});
    }
  }
}

interface BeforeFileSnapshot {
  path: string;
  exists: boolean;
  content: string | null;
}

const MAX_TOOL_BEFORE_CACHE = 200;
const recentToolBeforeCache = new Map<string, BeforeFileSnapshot[]>();

function cacheToolBeforeSnapshots(key: string, entries: BeforeFileSnapshot[]): void {
  if (entries.length === 0) return;
  if (recentToolBeforeCache.has(key)) recentToolBeforeCache.delete(key);
  recentToolBeforeCache.set(key, entries);
  while (recentToolBeforeCache.size > MAX_TOOL_BEFORE_CACHE) {
    const oldest = recentToolBeforeCache.keys().next().value;
    if (oldest === undefined) break;
    recentToolBeforeCache.delete(oldest);
  }
}

function getCachedToolBeforeSnapshots(sessionId: string, toolCallId: string): BeforeFileSnapshot[] {
  if (!sessionId || !toolCallId) return [];
  return recentToolBeforeCache.get(`${sessionId}::${toolCallId}`) ?? [];
}

let snapshotWriteChain: Promise<void> = Promise.resolve();

function runSnapshotTask<T>(operation: () => Promise<T>): Promise<T> {
  const next = snapshotWriteChain.then(operation, operation);
  snapshotWriteChain = next.then(() => undefined, () => undefined);
  return next;
}

function resolveSessionContext(
  state: AgentHostState,
  sessionId: string,
  explicitCwd?: string,
): { session: AgentHostState["session"]; workspace: string } {
  const session =
    state.resolveSession?.(sessionId) ??
    (state.session?.sessionId === sessionId ? state.session : null);
  const rawCwd =
    (typeof explicitCwd === "string" && explicitCwd.trim() ? explicitCwd.trim() : undefined) ??
    (session as { cwd?: string } | null)?.cwd ??
    state.cwd;
  const workspace = rawCwd ? resolve(rawCwd) : resolve(defaultAgentWorkspaceDir());
  return { session, workspace };
}

async function captureFileSnapshot(
  state: AgentHostState,
  sessionId: string,
  toolCallId: string,
  toolName: string,
  args: unknown,
): Promise<void> {
  const paths = extractFileMutationPaths(toolName, args);
  if (!paths.length) return;

  const { workspace } = resolveSessionContext(state, sessionId);
  const preCaptured: FileSnapshot[] = [];
  const cacheKey = `${sessionId}::${toolCallId}`;

  // Capture file stats/content synchronously before tool execution begins mutating disk.
  for (const pathValue of paths) {
    const absolute = resolve(workspace, pathValue);
    if (!isWithinWorkspace(workspace, absolute)) continue;
    let existing: ReturnType<typeof statSync> | undefined;
    try {
      existing = statSync(absolute);
    } catch {
      existing = undefined;
    }
    if (existing && !existing.isFile()) continue;
    let content: string | null = null;
    if (existing?.isFile()) {
      try {
        content = readFileSync(absolute, "utf8");
      } catch {
        content = null;
      }
    }
    preCaptured.push({
      toolCallId,
      promptId: null,
      tool: toolName,
      path: absolute,
      exists: Boolean(existing?.isFile()),
      content,
      capturedAt: Date.now(),
    });
  }
  if (!preCaptured.length) return;

  cacheToolBeforeSnapshots(
    cacheKey,
    preCaptured.map((item) => ({ path: item.path, exists: item.exists, content: item.content })),
  );

  return runSnapshotTask(async () => {
    const snapshot = await loadRewindSnapshots();
    const sessionMap = snapshot.sessions[sessionId] ?? {};
    const promptId = currentPromptIdForSession(state, sessionId);
    const bucket = sessionMap[promptId ?? ""] ?? [];
    let dirty = false;
    for (const entry of preCaptured) {
      if (bucket.some((existingEntry) => existingEntry.toolCallId === toolCallId && sameSnapshotPath(existingEntry.path, entry.path))) {
        continue;
      }
      bucket.push({ ...entry, promptId });
      dirty = true;
    }
    if (!dirty || !bucket.length) return;
    sessionMap[promptId ?? ""] = bucket;
    snapshot.sessions[sessionId] = sessionMap;
    await persistRewindSnapshots([sessionId]);
  });
}

function isWithinWorkspace(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !rel.startsWith("../") && !isAbsolute(rel));
}

function shellWords(command: string): string[] {
  return [...command.matchAll(/(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^']*)'|([^\s;&|]+))/g)]
    .map((match) => match[1] ?? match[2] ?? match[3] ?? "")
    .filter(Boolean);
}

function extractBashMutationPaths(command: string): string[] {
  const paths = new Set<string>();
  const add = (value: string): void => {
    const cleaned = value.replace(/[;,]+$/, "");
    if (!cleaned || cleaned === "-" || cleaned.startsWith("-") || cleaned.startsWith("$")) return;
    if (["/dev/null", "/dev/stdout", "/dev/stderr", "&1", "&2"].includes(cleaned)) return;
    paths.add(cleaned);
  };
  for (const match of command.matchAll(/>{1,2}\s*(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g)) add(match[1] ?? match[2] ?? match[3] ?? "");
  for (const match of command.matchAll(/(?:^|[;&|]\s*)(?:touch|rm|mv|cp|install|truncate|tee)\b([^;&|]*)/g)) {
    for (const word of shellWords(match[1] ?? "")) add(word);
  }
  for (const match of command.matchAll(/\bsed\b[^;&|]*\s(?:-i(?:\S*)?\s+)?(?:"[^"]+"|'[^']+'|[^\s;&|]+)\s+([^;&|\s]+)/g)) add(match[1] ?? "");
  return [...paths];
}

function extractFileMutationPaths(toolName: string, args: unknown): string[] {
  if (!args || typeof args !== "object") return [];
  const obj = args as Record<string, unknown>;
  const key = (toolName || "").trim().toLowerCase();
  if (
    key === "write" ||
    key === "write_file" ||
    key === "create_file" ||
    key === "edit" ||
    key === "edit_file" ||
    key === "insert_edit" ||
    key === "apply_patch"
  ) {
    const out = new Set<string>();
    const pathValue = obj.path ?? obj.file_path ?? obj.file;
    if (typeof pathValue === "string" && pathValue) out.add(pathValue);
    const patch = typeof obj.patchText === "string" ? obj.patchText : typeof obj.patch === "string" ? obj.patch : "";
    if (patch) {
      for (const m of patch.matchAll(/^(?:\+\+\+\s+(?:b\/)?|\*\*\*\s+(?:Update|Add|Delete)\s+File:\s*)([^\r\n]+)/gm)) {
        if (m[1]) out.add(m[1].trim());
      }
    }
    return [...out];
  }
  if (key === "multiedit" || key === "multi_edit") {
    const out = new Set<string>();
    if (typeof obj.path === "string" && obj.path) out.add(obj.path);
    if (Array.isArray(obj.edits)) {
      for (const item of obj.edits) {
        if (item && typeof item === "object" && typeof (item as { path?: unknown }).path === "string") {
          const p = (item as { path: string }).path;
          if (p) out.add(p);
        }
      }
    }
    return [...out];
  }
  if (key === "astrename" || key === "astimports") {
    const out = new Set<string>();
    if (typeof obj.file === "string" && obj.file) out.add(obj.file);
    if (typeof obj.path === "string" && obj.path) out.add(obj.path);
    return [...out];
  }
  if (key === "codeformat") {
    const out = new Set<string>();
    if (typeof obj.file === "string" && obj.file) out.add(obj.file);
    if (typeof obj.path === "string" && obj.path) out.add(obj.path);
    if (Array.isArray(obj.files)) {
      for (const f of obj.files) if (typeof f === "string" && f) out.add(f);
    }
    return [...out];
  }
  if (key === "fscopy" || key === "fsmove") {
    const out = new Set<string>();
    if (typeof obj.src === "string" && obj.src && key === "fsmove") out.add(obj.src);
    if (typeof obj.from === "string" && obj.from && key === "fsmove") out.add(obj.from);
    if (typeof obj.dest === "string" && obj.dest) out.add(obj.dest);
    if (typeof obj.destination === "string" && obj.destination) out.add(obj.destination);
    if (typeof obj.to === "string" && obj.to) out.add(obj.to);
    return [...out];
  }
  if (key === "fstrash") {
    const out = new Set<string>();
    if (typeof obj.path === "string" && obj.path) out.add(obj.path);
    if (Array.isArray(obj.paths)) {
      for (const p of obj.paths) if (typeof p === "string" && p) out.add(p);
    }
    return [...out];
  }
  if (key === "fsrenamebatch") {
    const out = new Set<string>();
    if (Array.isArray(obj.operations)) {
      for (const op of obj.operations) {
        if (op && typeof op === "object") {
          const rec = op as Record<string, unknown>;
          if (typeof rec.from === "string" && rec.from) out.add(rec.from);
          if (typeof rec.to === "string" && rec.to) out.add(rec.to);
        }
      }
    }
    if (Array.isArray(obj.files)) {
      for (const f of obj.files) if (typeof f === "string" && f) out.add(f);
    }
    return [...out];
  }
  if (key === "bash" || key === "powershell") {
    const command = obj.command;
    return typeof command === "string" ? extractBashMutationPaths(command) : [];
  }
  return [];
}

function currentPromptIdForSession(state: AgentHostState, sessionId: string): string | null {
  const { session } = resolveSessionContext(state, sessionId);
  if (!session) return null;
  try {
    const entries = session.sessionManager.getEntries();
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i];
      if (entry && entry.type === "message" && entry.message?.role === "user") return entry.id;
    }
  } catch {
     
  }
  return null;
}

function resolveTargetForSession(
  workspace: string,
  targetPath: string,
  sessionMap?: Record<string, FileSnapshot[]>,
): { absTarget: string; trusted: boolean } {
  const absCandidate = resolve(workspace, targetPath);
  if (sessionMap) {
    for (const entries of Object.values(sessionMap)) {
      for (const entry of entries) {
        if (sameSnapshotPath(entry.path, absCandidate)) {
          return { absTarget: resolve(entry.path), trusted: true };
        }
      }
    }
    if (!isAbsolute(targetPath)) {
      const normalizedRel = targetPath.trim().replace(/^[./\\]+/, "").replace(/\\/g, "/");
      if (normalizedRel && !normalizedRel.split("/").includes("..")) {
        const suffix = `/${normalizedRel}`;
        const matches = new Set<string>();
        for (const entries of Object.values(sessionMap)) {
          for (const entry of entries) {
            const normEntry = resolve(entry.path).replace(/\\/g, "/");
            const hit = process.platform === "win32"
              ? normEntry.toLowerCase().endsWith(suffix.toLowerCase())
              : normEntry.endsWith(suffix);
            if (hit) matches.add(toSnapshotPathKey(entry.path));
          }
        }
        if (matches.size === 1) {
          const matchedKey = [...matches][0]!;
          for (const entries of Object.values(sessionMap)) {
            const found = entries.find((entry) => toSnapshotPathKey(entry.path) === matchedKey);
            if (found) return { absTarget: resolve(found.path), trusted: true };
          }
        }
      }
    }
  }
  return { absTarget: absCandidate, trusted: isWithinWorkspace(workspace, absCandidate) };
}

async function restoreFileSnapshots(
  state: AgentHostState,
  sessionId: string,
  targetPromptId: string,
): Promise<{ restored: number; skipped: number }> {
  return runSnapshotTask(async () => {
    const snapshot = await loadRewindSnapshots();
    const sessionMap = snapshot.sessions[sessionId];
    if (!sessionMap) return { restored: 0, skipped: 0 };

    const { session, workspace } = resolveSessionContext(state, sessionId);
    const promptOrder = new Map<string, number>();
    for (const [index, entry] of (session?.sessionManager.getEntries() ?? []).entries()) {
      if (entry.type === "message" && entry.message.role === "user") promptOrder.set(entry.id, index);
    }
    const targetOrder = promptOrder.get(targetPromptId);
    if (targetOrder === undefined) return { restored: 0, skipped: 0 };
    const buckets: Array<{ promptId: string; entries: FileSnapshot[]; order: number }> = [];
    for (const [promptId, entries] of Object.entries(sessionMap)) {
      const order = promptOrder.get(promptId);
      if (order !== undefined && order > targetOrder) buckets.push({ promptId, entries, order });
    }
    buckets.sort((a, b) => b.order - a.order);
    let restored = 0;
    let skipped = 0;
    for (const bucket of buckets) {
      for (const entry of [...bucket.entries].reverse()) {
        try {
          if (!isWithinWorkspace(workspace, resolve(entry.path))) {
            skipped += 1;
            continue;
          }
          if (entry.exists) {
            await mkdir(dirname(entry.path), { recursive: true });
            await writeFile(entry.path, entry.content ?? "", "utf8");
          } else {
            await rm(entry.path, { force: true });
          }
          recordSessionDecision(snapshot, sessionId, entry.path, "undo", [entry.toolCallId]);
          restored += 1;
        } catch {
          skipped += 1;
        }
      }
      delete sessionMap[bucket.promptId];
    }
    if (Object.keys(sessionMap).length === 0) delete snapshot.sessions[sessionId];
    await persistRewindSnapshots([sessionId]);
    return { restored, skipped };
  });
}

async function listFileSnapshots(sessionId: string): Promise<FileSnapshot[]> {
  return runSnapshotTask(async () => {
    const snapshot = await loadRewindSnapshots();
    const sessionMap = snapshot.sessions[sessionId] ?? {};
    const out: FileSnapshot[] = [];
    for (const entries of Object.values(sessionMap)) {
      for (const entry of entries) out.push(entry);
    }
    return out.sort((a, b) => b.capturedAt - a.capturedAt);
  });
}

async function restoreSingleFileSnapshot(
  state: AgentHostState,
  sessionId: string,
  targetPath: string,
  options?: { cwd?: string; toolCallIds?: readonly string[] },
): Promise<{ ok: boolean; restored: boolean; deleted: boolean; path?: string }> {
  return runSnapshotTask(async () => {
    const snapshot = await loadRewindSnapshots();
    const sessionMap = snapshot.sessions[sessionId];
    if (!sessionMap) return { ok: false, restored: false, deleted: false };

    const { workspace } = resolveSessionContext(state, sessionId, options?.cwd);
    const { absTarget, trusted } = resolveTargetForSession(workspace, targetPath, sessionMap);
    if (!trusted) {
      return { ok: false, restored: false, deleted: false };
    }

    let earliest: FileSnapshot | null = null;
    const snapshotToolCallIds: string[] = [];
    for (const entries of Object.values(sessionMap)) {
      for (const entry of entries) {
        if (sameSnapshotPath(entry.path, absTarget)) {
          snapshotToolCallIds.push(entry.toolCallId);
          if (!earliest || entry.capturedAt < earliest.capturedAt) {
            earliest = entry;
          }
        }
      }
    }
    if (!earliest) return { ok: false, restored: false, deleted: false };

    let deleted = false;
    if (earliest.exists) {
      await mkdir(dirname(absTarget), { recursive: true });
      await writeFile(absTarget, earliest.content ?? "", "utf8");
    } else {
      await rm(absTarget, { force: true });
      deleted = true;
    }

    for (const [promptId, entries] of Object.entries(sessionMap)) {
      const remaining = entries.filter((entry) => !sameSnapshotPath(entry.path, absTarget));
      if (remaining.length === 0) delete sessionMap[promptId];
      else sessionMap[promptId] = remaining;
    }
    if (Object.keys(sessionMap).length === 0) delete snapshot.sessions[sessionId];

    recordSessionDecision(
      snapshot,
      sessionId,
      absTarget,
      "undo",
      mergeUniqueIds(snapshotToolCallIds, options?.toolCallIds),
    );
    await persistRewindSnapshots([sessionId]);
    return { ok: true, restored: true, deleted, path: absTarget };
  });
}

async function acceptFileSnapshots(
  state: AgentHostState,
  sessionId: string,
  targetPath?: string,
  options?: { cwd?: string; toolCallIds?: readonly string[]; files?: readonly KeepFileInput[] },
): Promise<{ ok: boolean; cleared: number }> {
  return runSnapshotTask(async () => {
    const snapshot = await loadRewindSnapshots();
    const sessionMap = snapshot.sessions[sessionId];
    const { workspace } = resolveSessionContext(state, sessionId, options?.cwd);

    let cleared = 0;
    if (!targetPath) {
      const snapshotToolIdsByPath = new Map<string, { path: string; toolCallIds: string[] }>();
      if (sessionMap) {
        for (const entries of Object.values(sessionMap)) {
          cleared += entries.length;
          for (const entry of entries) {
            const key = toSnapshotPathKey(entry.path);
            const bucket = snapshotToolIdsByPath.get(key) ?? { path: resolve(entry.path), toolCallIds: [] };
            bucket.toolCallIds.push(entry.toolCallId);
            snapshotToolIdsByPath.set(key, bucket);
          }
        }
        delete snapshot.sessions[sessionId];
      }
      for (const bucket of snapshotToolIdsByPath.values()) {
        recordSessionDecision(snapshot, sessionId, bucket.path, "keep", bucket.toolCallIds);
      }
      for (const item of options?.files ?? []) {
        if (!item?.filePath) continue;
        const { absTarget, trusted } = resolveTargetForSession(workspace, item.filePath);
        if (!trusted) continue;
        recordSessionDecision(snapshot, sessionId, absTarget, "keep", item.toolCallIds ?? []);
      }
    } else {
      const { absTarget, trusted } = resolveTargetForSession(workspace, targetPath, sessionMap);
      if (!trusted) return { ok: false, cleared: 0 };
      const snapshotToolCallIds: string[] = [];
      if (sessionMap) {
        for (const [promptId, entries] of Object.entries(sessionMap)) {
          const remaining: FileSnapshot[] = [];
          for (const entry of entries) {
            if (sameSnapshotPath(entry.path, absTarget)) {
              cleared += 1;
              snapshotToolCallIds.push(entry.toolCallId);
            } else {
              remaining.push(entry);
            }
          }
          if (remaining.length === 0) delete sessionMap[promptId];
          else sessionMap[promptId] = remaining;
        }
        if (Object.keys(sessionMap).length === 0) delete snapshot.sessions[sessionId];
      }
      recordSessionDecision(
        snapshot,
        sessionId,
        absTarget,
        "keep",
        mergeUniqueIds(snapshotToolCallIds, options?.toolCallIds),
      );
    }
    await persistRewindSnapshots([sessionId]);
    return { ok: true, cleared };
  });
}

async function listFileDecisions(
  state: AgentHostState,
  sessionId: string,
  explicitCwd?: string,
): Promise<SessionFileDecisionsResponse> {
  return runSnapshotTask(async () => {
    void state;
    void explicitCwd;
    const snapshot = await loadRewindSnapshots();
    const decisions = Object.values(snapshot.decisions?.[sessionId] ?? {});
    const snapshotPathMap = new Map<string, string>();
    for (const entries of Object.values(snapshot.sessions[sessionId] ?? {})) {
      for (const entry of entries) {
        const key = toSnapshotPathKey(entry.path);
        if (!snapshotPathMap.has(key)) snapshotPathMap.set(key, resolve(entry.path));
      }
    }
    return {
      decisions,
      snapshotPaths: [...snapshotPathMap.values()],
    };
  });
}

async function clearSessionFileDecisions(sessionId: string): Promise<void> {
  return runSnapshotTask(async () => {
    const snapshot = await loadRewindSnapshots();
    let dirty = false;
    if (snapshot.sessions[sessionId]) {
      delete snapshot.sessions[sessionId];
      dirty = true;
    }
    if (snapshot.decisions?.[sessionId]) {
      delete snapshot.decisions[sessionId];
      dirty = true;
    }
    if (dirty) await persistRewindSnapshots([sessionId]);
  });
}

export {
  captureFileSnapshot,
  getCachedToolBeforeSnapshots,
  restoreFileSnapshots,
  listFileSnapshots,
  restoreSingleFileSnapshot,
  acceptFileSnapshots,
  listFileDecisions,
  clearSessionFileDecisions,
  sameSnapshotPath,
  toSnapshotPathKey,
  resolveRewindBlobStore,
};
export type { FileSnapshot, BeforeFileSnapshot };
