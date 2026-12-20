/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRequire } from "node:module";
import { copyFile, open, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const nodeRequire = createRequire(import.meta.url);

export type ExternalAgentSourceId = "claude" | "cursor" | "antigravity" | "codex";

export interface DetectedSkillEntry {
  name: string;
  sourcePath: string;
  kind: "directory" | "markdown";
  description?: string;
}

export interface DetectedRuleEntry {
  name: string;
  sourcePath: string;
}

export interface DetectedMcpEntry {
  name: string;
  config: Record<string, unknown>;
  hasSecretEnv: boolean;
}

export interface DetectedSessionSummary {
  sessionId?: string;
  cwd?: string;
  updatedAtMs: number;
  goalOrLastUser?: string;
  lastAssistantSummary?: string;
  editedFiles: string[];
  stoppedAtNote?: string;
  artifactPaths: string[];
}

export interface DetectedAgentHandoff {
  id: string;
  source: ExternalAgentSourceId;
  label: string;
  cwd?: string;
  updatedAtMs: number;
  skills: DetectedSkillEntry[];
  rules: DetectedRuleEntry[];
  mcpServers: DetectedMcpEntry[];
  sessionSummary?: DetectedSessionSummary;
}

export interface DetectExternalHandoffsOptions {
  cwd?: string;
  homeDir?: string;
  appDataDir?: string;
}

const HEAD_TAIL_READ_BYTES = 96 * 1024;
const SECRET_KEY_RE = /(?:key|token|secret|password|auth|credential|bearer)/i;
const SECRET_VALUE_RE = /(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|Bearer\s+[A-Za-z0-9._-]{12,}|AIza[0-9A-Za-z_-]{20,})/;

function cleanText(input: string, maxLen = 600): string {
  const collapsed = input
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*/gi, "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen).trimEnd()}...`;
}

function hasLikelySecretEnv(config: Record<string, unknown>): boolean {
  const env = config.env && typeof config.env === "object" ? (config.env as Record<string, unknown>) : null;
  if (env) {
    for (const [k, v] of Object.entries(env)) {
      if (typeof v !== "string") continue;
      if (v.startsWith("${") && v.endsWith("}")) continue;
      if (SECRET_KEY_RE.test(k) && v.trim().length > 0) return true;
      if (SECRET_VALUE_RE.test(v)) return true;
    }
  }
  const headers = config.headers && typeof config.headers === "object" ? (config.headers as Record<string, unknown>) : null;
  if (headers) {
    for (const [k, v] of Object.entries(headers)) {
      if (typeof v === "string" && (SECRET_KEY_RE.test(k) || SECRET_VALUE_RE.test(v))) return true;
    }
  }
  return false;
}

async function readHeadTailUtf8(filePath: string, budget = HEAD_TAIL_READ_BYTES): Promise<string> {
  let fh: Awaited<ReturnType<typeof open>> | null = null;
  try {
    fh = await open(filePath, "r");
    const st = await fh.stat();
    if (st.size === 0) return "";
    if (st.size <= budget * 2) {
      const buf = Buffer.alloc(st.size);
      await fh.read(buf, 0, st.size, 0);
      return buf.toString("utf8");
    }
    const headBuf = Buffer.alloc(budget);
    const tailBuf = Buffer.alloc(budget);
    await fh.read(headBuf, 0, budget, 0);
    await fh.read(tailBuf, 0, budget, st.size - budget);
    return `${headBuf.toString("utf8")}\n${tailBuf.toString("utf8")}`;
  } catch {
    return "";
  } finally {
    await fh?.close().catch(() => undefined);
  }
}

async function safeStatMtime(pathValue: string): Promise<number> {
  try {
    const st = await stat(pathValue);
    return st.mtimeMs;
  } catch {
    return 0;
  }
}

async function scanSkillRoot(root: string, seenNames: Set<string>, out: DetectedSkillEntry[]): Promise<void> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      const skillMd = join(root, entry.name, "SKILL.md");
      try {
        const raw = await readFile(skillMd, "utf8");
        if (seenNames.has(entry.name)) continue;
        seenNames.add(entry.name);
        const description = raw.match(/^description:\s*["']?(.+?)["']?\s*$/m)?.[1]?.trim();
        out.push({
          name: entry.name,
          sourcePath: join(root, entry.name),
          kind: "directory",
          ...(description ? { description } : {}),
        });
      } catch {
        // Ignore directories without SKILL.md
      }
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      const base = basename(entry.name, ".md");
      if (seenNames.has(base)) continue;
      seenNames.add(base);
      const filePath = join(root, entry.name);
      try {
        const raw = await readFile(filePath, "utf8");
        const description = raw.match(/^description:\s*["']?(.+?)["']?\s*$/m)?.[1]?.trim();
        out.push({
          name: base,
          sourcePath: filePath,
          kind: "markdown",
          ...(description ? { description } : {}),
        });
      } catch {
        // Skip unreadable files
      }
    }
  }
}

async function scanRuleCandidates(paths: readonly string[], seenPaths: Set<string>, out: DetectedRuleEntry[]): Promise<void> {
  for (const candidate of paths) {
    const abs = resolve(candidate);
    if (seenPaths.has(abs)) continue;
    const mtime = await safeStatMtime(abs);
    if (mtime <= 0) continue;
    seenPaths.add(abs);
    out.push({ name: basename(abs), sourcePath: abs });
  }
}

async function scanRuleDir(dir: string, seenPaths: Set<string>, out: DetectedRuleEntry[]): Promise<void> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const files = entries
    .filter((e) => e.isFile() && /\.(md|mdc|txt)$/i.test(e.name))
    .map((e) => join(dir, e.name));
  await scanRuleCandidates(files, seenPaths, out);
}

async function readMcpJsonServers(
  filePath: string,
  extraCwd: string | undefined,
  seenNames: Set<string>,
  out: DetectedMcpEntry[],
): Promise<void> {
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8")) as Record<string, unknown>;
    const collect = (mapObj: unknown) => {
      if (!mapObj || typeof mapObj !== "object") return;
      for (const [name, cfg] of Object.entries(mapObj as Record<string, unknown>)) {
        if (!cfg || typeof cfg !== "object" || seenNames.has(name)) continue;
        seenNames.add(name);
        const rec = cfg as Record<string, unknown>;
        out.push({ name, config: rec, hasSecretEnv: hasLikelySecretEnv(rec) });
      }
    };
    collect(parsed.mcpServers);
    if (extraCwd && parsed.projects && typeof parsed.projects === "object") {
      const proj = (parsed.projects as Record<string, { mcpServers?: unknown }>)[resolve(extraCwd)] ??
        (parsed.projects as Record<string, { mcpServers?: unknown }>)[extraCwd];
      if (proj) collect(proj.mcpServers);
    }
  } catch {
    // Missing or malformed mcp json
  }
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const chunks: string[] = [];
  for (const part of content) {
    if (!part || typeof part !== "object") continue;
    const p = part as { type?: unknown; text?: unknown };
    if ((p.type === "text" || p.type === "input_text" || p.type === "output_text") && typeof p.text === "string") {
      chunks.push(p.text);
    }
  }
  return chunks.join("\n");
}

function parseJsonlSessionSummary(raw: string, fallbackUpdatedAt: number): DetectedSessionSummary | undefined {
  if (!raw.trim()) return undefined;
  let sessionId: string | undefined;
  let cwd: string | undefined;
  let lastUser = "";
  let lastAssistant = "";
  const editedFiles = new Set<string>();

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof obj.sessionId === "string" && !sessionId) sessionId = obj.sessionId;
      if (typeof obj.id === "string" && obj.type === "session" && !sessionId) sessionId = obj.id;
      if (typeof obj.cwd === "string" && obj.cwd.trim()) cwd = obj.cwd.trim();
      const msg = (obj.message && typeof obj.message === "object" ? obj.message : obj) as Record<string, unknown>;
      const role = typeof msg.role === "string" ? msg.role : typeof obj.type === "string" ? obj.type : "";
      if (role === "user") {
        const t = extractTextFromMessageContent(msg.content);
        if (t.trim()) lastUser = cleanText(t, 450);
      } else if (role === "assistant") {
        const t = extractTextFromMessageContent(msg.content);
        if (t.trim()) lastAssistant = cleanText(t, 700);
        if (Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (!part || typeof part !== "object") continue;
            const p = part as { type?: unknown; name?: unknown; input?: unknown };
            if (p.type === "tool_use" && typeof p.name === "string" && /(?:edit|write|create|patch)/i.test(p.name)) {
              const inp = p.input as Record<string, unknown> | undefined;
              const fp = inp?.file_path ?? inp?.path ?? inp?.filePath;
              if (typeof fp === "string" && fp.trim()) editedFiles.add(fp.trim());
            }
          }
        }
      }
    } catch {
      // Ignore partial head/tail split lines
    }
  }

  if (!lastUser && !lastAssistant && editedFiles.size === 0 && !cwd) return undefined;
  return {
    sessionId,
    cwd,
    updatedAtMs: fallbackUpdatedAt,
    ...(lastUser ? { goalOrLastUser: lastUser } : {}),
    ...(lastAssistant ? { lastAssistantSummary: lastAssistant } : {}),
    editedFiles: [...editedFiles].slice(0, 20),
    artifactPaths: [],
  };
}

async function findNewestFileRecursive(rootDir: string, ext: string, maxDepth = 3): Promise<{ path: string; mtimeMs: number } | null> {
  let best: { path: string; mtimeMs: number } | null = null;
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth) return;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full, depth + 1);
      } else if (entry.isFile() && entry.name.endsWith(ext)) {
        const mtimeMs = await safeStatMtime(full);
        if (mtimeMs > (best?.mtimeMs ?? 0)) {
          best = { path: full, mtimeMs };
        }
      }
    }
  }
  await walk(rootDir, 0);
  return best;
}

async function detectClaude(home: string, cwd?: string): Promise<DetectedAgentHandoff | null> {
  const skills: DetectedSkillEntry[] = [];
  const skillNames = new Set<string>();
  await scanSkillRoot(join(home, ".claude", "skills"), skillNames, skills);
  await scanSkillRoot(join(home, ".claude", "commands"), skillNames, skills);
  if (cwd) {
    await scanSkillRoot(join(cwd, ".claude", "skills"), skillNames, skills);
    await scanSkillRoot(join(cwd, ".claude", "commands"), skillNames, skills);
  }

  const rules: DetectedRuleEntry[] = [];
  const seenRules = new Set<string>();
  await scanRuleCandidates(
    [join(home, ".claude", "CLAUDE.md"), ...(cwd ? [join(cwd, "CLAUDE.md")] : [])],
    seenRules,
    rules,
  );
  await scanRuleDir(join(home, ".claude", "rules"), seenRules, rules);
  if (cwd) await scanRuleDir(join(cwd, ".claude", "rules"), seenRules, rules);

  const mcpServers: DetectedMcpEntry[] = [];
  const seenMcp = new Set<string>();
  await readMcpJsonServers(join(home, ".claude.json"), cwd, seenMcp, mcpServers);
  if (cwd) await readMcpJsonServers(join(cwd, ".mcp.json"), cwd, seenMcp, mcpServers);

  const newestLog = await findNewestFileRecursive(join(home, ".claude", "projects"), ".jsonl", 2);
  let sessionSummary: DetectedSessionSummary | undefined;
  if (newestLog) {
    const raw = await readHeadTailUtf8(newestLog.path);
    sessionSummary = parseJsonlSessionSummary(raw, newestLog.mtimeMs);
  }

  const resolvedCwd = sessionSummary?.cwd || cwd;
  if (skills.length === 0 && rules.length === 0 && mcpServers.length === 0 && !sessionSummary) {
    return null;
  }
  const latestMtime = Math.max(
    sessionSummary?.updatedAtMs ?? 0,
    ...(await Promise.all(rules.slice(0, 3).map((r) => safeStatMtime(r.sourcePath)))),
  );
  return {
    id: "handoff-claude",
    source: "claude",
    label: "Claude Code",
    ...(resolvedCwd ? { cwd: resolvedCwd } : {}),
    updatedAtMs: latestMtime,
    skills,
    rules,
    mcpServers,
    ...(sessionSummary ? { sessionSummary } : {}),
  };
}

function decodeWorkspaceFolderUri(uri: string): string {
  if (!uri.startsWith("file://")) return "";
  try {
    let decoded = decodeURIComponent(new URL(uri).pathname);
    if (process.platform === "win32" && /^\/[a-zA-Z]:/.test(decoded)) {
      decoded = decoded.slice(1);
    }
    return decoded;
  } catch {
    return "";
  }
}

async function probeCursorStateDbReadOnly(dbPath: string): Promise<{ lastUser?: string; lastAssistant?: string; title?: string } | null> {
  const tempCopy = join(tmpdir(), `cursor-probe-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.vscdb`);
  try {
    await copyFile(dbPath, tempCopy);
    const sqlite = nodeRequire("node:sqlite") as {
      DatabaseSync?: new (path: string, opts?: { readOnly?: boolean }) => {
        prepare: (sql: string) => { get: (...args: unknown[]) => { value?: string } | undefined };
        close: () => void;
      };
    };
    if (!sqlite?.DatabaseSync) return null;
    const db = new sqlite.DatabaseSync(tempCopy, { readOnly: true });
    try {
      const row = db
        .prepare("SELECT value FROM ItemTable WHERE key IN ('composer.composerData', 'workbench.panel.aichat.view.aichat.chatdata') LIMIT 1")
        .get();
      if (!row?.value) return null;
      const parsed = JSON.parse(row.value) as {
        allComposers?: Array<{ name?: string; lastUpdatedAt?: number }>;
        tabs?: Array<{ chatTitle?: string; bubbles?: Array<{ type?: string; text?: string }> }>;
      };
      const composer = parsed.allComposers?.[0];
      const tab = parsed.tabs?.[0];
      const bubbles = Array.isArray(tab?.bubbles) ? tab!.bubbles! : [];
      const lastUser = [...bubbles].reverse().find((b) => b.type === "user" && b.text)?.text;
      const lastAi = [...bubbles].reverse().find((b) => b.type !== "user" && b.text)?.text;
      const title = composer?.name || tab?.chatTitle;
      if (!title && !lastUser && !lastAi) return null;
      return {
        ...(title ? { title: cleanText(title, 120) } : {}),
        ...(lastUser ? { lastUser: cleanText(lastUser, 450) } : {}),
        ...(lastAi ? { lastAssistant: cleanText(lastAi, 700) } : {}),
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  } finally {
    await rm(tempCopy, { force: true }).catch(() => undefined);
  }
}

async function detectCursor(home: string, appData: string, cwd?: string): Promise<DetectedAgentHandoff | null> {
  const skills: DetectedSkillEntry[] = [];
  const skillNames = new Set<string>();
  await scanSkillRoot(join(home, ".cursor", "skills"), skillNames, skills);
  if (cwd) await scanSkillRoot(join(cwd, ".cursor", "skills"), skillNames, skills);

  const rules: DetectedRuleEntry[] = [];
  const seenRules = new Set<string>();
  if (cwd) {
    await scanRuleCandidates([join(cwd, ".cursorrules")], seenRules, rules);
    await scanRuleDir(join(cwd, ".cursor", "rules"), seenRules, rules);
  }
  await scanRuleDir(join(home, ".cursor", "rules"), seenRules, rules);

  const mcpServers: DetectedMcpEntry[] = [];
  const seenMcp = new Set<string>();
  await readMcpJsonServers(join(home, ".cursor", "mcp.json"), cwd, seenMcp, mcpServers);
  if (cwd) await readMcpJsonServers(join(cwd, ".cursor", "mcp.json"), cwd, seenMcp, mcpServers);

  // Discover most recent Cursor workspace & optional read-only state probe
  let detectedCwd = cwd;
  let newestStorageMtime = 0;
  let newestStateDbPath: string | undefined;
  const wsStorageDir = join(appData, "Cursor", "User", "workspaceStorage");
  try {
    const dirs = await readdir(wsStorageDir, { withFileTypes: true });
    for (const d of dirs.slice(0, 40)) {
      if (!d.isDirectory()) continue;
      const wsJson = join(wsStorageDir, d.name, "workspace.json");
      const mtime = await safeStatMtime(wsJson);
      if (mtime <= newestStorageMtime) continue;
      try {
        const parsed = JSON.parse(await readFile(wsJson, "utf8")) as { folder?: string };
        const folderPath = typeof parsed.folder === "string" ? decodeWorkspaceFolderUri(parsed.folder) : "";
        if (folderPath) {
          newestStorageMtime = mtime;
          if (!detectedCwd) detectedCwd = folderPath;
          newestStateDbPath = join(wsStorageDir, d.name, "state.vscdb");
        }
      } catch {
        // Ignore unreadable workspace.json
      }
    }
  } catch {
    // Cursor workspaceStorage absent
  }

  let sessionSummary: DetectedSessionSummary | undefined;
  if (newestStateDbPath) {
    const probed = await probeCursorStateDbReadOnly(newestStateDbPath);
    if (probed) {
      sessionSummary = {
        cwd: detectedCwd,
        updatedAtMs: newestStorageMtime,
        ...(probed.lastUser || probed.title ? { goalOrLastUser: probed.lastUser || probed.title } : {}),
        ...(probed.lastAssistant ? { lastAssistantSummary: probed.lastAssistant } : {}),
        editedFiles: [],
        artifactPaths: [],
      };
    }
  }

  if (skills.length === 0 && rules.length === 0 && mcpServers.length === 0 && !sessionSummary && !newestStorageMtime) {
    return null;
  }

  return {
    id: "handoff-cursor",
    source: "cursor",
    label: "Cursor",
    ...(detectedCwd ? { cwd: detectedCwd } : {}),
    updatedAtMs: Math.max(newestStorageMtime, ...(await Promise.all(rules.slice(0, 3).map((r) => safeStatMtime(r.sourcePath))))),
    skills,
    rules,
    mcpServers,
    ...(sessionSummary ? { sessionSummary } : {}),
  };
}

async function detectAntigravity(home: string, cwd?: string): Promise<DetectedAgentHandoff | null> {
  const skills: DetectedSkillEntry[] = [];
  const skillNames = new Set<string>();
  await scanSkillRoot(join(home, ".gemini", "antigravity", "skills"), skillNames, skills);
  await scanSkillRoot(join(home, ".gemini", "config", "skills"), skillNames, skills);

  const rules: DetectedRuleEntry[] = [];
  const seenRules = new Set<string>();
  await scanRuleCandidates(
    [join(home, ".gemini", "GEMINI.md"), ...(cwd ? [join(cwd, "GEMINI.md")] : [])],
    seenRules,
    rules,
  );

  const mcpServers: DetectedMcpEntry[] = [];
  const seenMcp = new Set<string>();
  await readMcpJsonServers(join(home, ".gemini", "antigravity", "mcp_config.json"), cwd, seenMcp, mcpServers);

  const brainRoot = join(home, ".gemini", "antigravity", "brain");
  let sessionSummary: DetectedSessionSummary | undefined;
  try {
    const entries = await readdir(brainRoot, { withFileTypes: true });
    let bestDir: { id: string; path: string; mtimeMs: number } | null = null;
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      const p = join(brainRoot, e.name);
      const mtimeMs = await safeStatMtime(p);
      if (mtimeMs > (bestDir?.mtimeMs ?? 0)) {
        bestDir = { id: e.name, path: p, mtimeMs };
      }
    }
    if (bestDir) {
      const artifactPaths: string[] = [];
      let goalOrLastUser = "";
      let lastAssistantSummary = "";
      for (const fname of ["task.md", "implementation_plan.md", "walkthrough.md"]) {
        const fpath = join(bestDir.path, fname);
        if ((await safeStatMtime(fpath)) > 0) {
          artifactPaths.push(fpath);
          const content = await readHeadTailUtf8(fpath, 4096);
          if (fname === "task.md" && content) goalOrLastUser = cleanText(content, 500);
          else if (!lastAssistantSummary && content) lastAssistantSummary = cleanText(content, 650);
        }
      }
      const transcriptPath = join(bestDir.path, ".system_generated", "logs", "transcript.jsonl");
      if ((await safeStatMtime(transcriptPath)) > 0) {
        const raw = await readHeadTailUtf8(transcriptPath);
        const parsed = parseJsonlSessionSummary(raw, bestDir.mtimeMs);
        if (parsed) {
          goalOrLastUser = parsed.goalOrLastUser || goalOrLastUser;
          lastAssistantSummary = parsed.lastAssistantSummary || lastAssistantSummary;
        }
      }
      if (goalOrLastUser || lastAssistantSummary || artifactPaths.length > 0) {
        sessionSummary = {
          sessionId: bestDir.id,
          ...(cwd ? { cwd } : {}),
          updatedAtMs: bestDir.mtimeMs,
          ...(goalOrLastUser ? { goalOrLastUser } : {}),
          ...(lastAssistantSummary ? { lastAssistantSummary } : {}),
          editedFiles: [],
          artifactPaths,
        };
      }
    }
  } catch {
    // Antigravity brain directory absent
  }

  if (skills.length === 0 && rules.length === 0 && mcpServers.length === 0 && !sessionSummary) {
    return null;
  }

  return {
    id: "handoff-antigravity",
    source: "antigravity",
    label: "Antigravity",
    ...(cwd ? { cwd } : {}),
    updatedAtMs: sessionSummary?.updatedAtMs ?? 0,
    skills,
    rules,
    mcpServers,
    ...(sessionSummary ? { sessionSummary } : {}),
  };
}

async function detectCodex(home: string, cwd?: string): Promise<DetectedAgentHandoff | null> {
  const skills: DetectedSkillEntry[] = [];
  const skillNames = new Set<string>();
  await scanSkillRoot(join(home, ".codex", "skills"), skillNames, skills);
  if (cwd) await scanSkillRoot(join(cwd, ".agents", "skills"), skillNames, skills);

  const rules: DetectedRuleEntry[] = [];
  const seenRules = new Set<string>();
  await scanRuleCandidates(
    [join(home, ".codex", "AGENTS.md"), ...(cwd ? [join(cwd, "AGENTS.md")] : [])],
    seenRules,
    rules,
  );

  const mcpServers: DetectedMcpEntry[] = [];
  const seenMcp = new Set<string>();
  await readMcpJsonServers(join(home, ".codex", "mcp.json"), cwd, seenMcp, mcpServers);

  const newestLog = await findNewestFileRecursive(join(home, ".codex", "sessions"), ".jsonl", 3);
  let sessionSummary: DetectedSessionSummary | undefined;
  if (newestLog) {
    const raw = await readHeadTailUtf8(newestLog.path);
    sessionSummary = parseJsonlSessionSummary(raw, newestLog.mtimeMs);
  }

  if (skills.length === 0 && rules.length === 0 && mcpServers.length === 0 && !sessionSummary) {
    return null;
  }
  return {
    id: "handoff-codex",
    source: "codex",
    label: "Codex",
    ...(sessionSummary?.cwd || cwd ? { cwd: sessionSummary?.cwd || cwd } : {}),
    updatedAtMs: sessionSummary?.updatedAtMs ?? 0,
    skills,
    rules,
    mcpServers,
    ...(sessionSummary ? { sessionSummary } : {}),
  };
}

export async function detectExternalAgentHandoffs(
  options: DetectExternalHandoffsOptions = {},
): Promise<DetectedAgentHandoff[]> {
  const home = options.homeDir ?? homedir();
  const appData =
    options.appDataDir ??
    process.env.APPDATA ??
    join(home, process.platform === "darwin" ? "Library/Application Support" : "AppData/Roaming");
  const cwd = options.cwd?.trim() ? resolve(options.cwd.trim()) : undefined;

  const detected = await Promise.all([
    detectClaude(home, cwd).catch(() => null),
    detectCursor(home, appData, cwd).catch(() => null),
    detectAntigravity(home, cwd).catch(() => null),
    detectCodex(home, cwd).catch(() => null),
  ]);

  return detected
    .filter((item): item is DetectedAgentHandoff => item !== null)
    .sort((a, b) => {
      const scoreA = a.skills.length * 3 + (a.sessionSummary ? 5 : 0) + a.rules.length + a.mcpServers.length;
      const scoreB = b.skills.length * 3 + (b.sessionSummary ? 5 : 0) + b.rules.length + b.mcpServers.length;
      return b.updatedAtMs - a.updatedAtMs || scoreB - scoreA;
    });
}
