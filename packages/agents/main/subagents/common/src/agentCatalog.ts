/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { agentRoot, workspaceRoot } from "../../../../../../src/app/code/electronMain/host/piResources/shared";

export type SubagentSource = "builtin" | "user" | "project" | "managed";

export interface SubagentPreset {
  /** Short id used by `multiAgent` and `agentCatalog`. */
  id: string;
  title: string;
  description: string;
  /** Role name handed to the team runner; the child prompt starts with it. */
  role: string;
  /** Role instructions prepended to every task for this agent. */
  systemPrompt: string;
  /** Tools the agent should prefer. Informational, the runner still enforces permissions. */
  tools: string[];
  /** Optional model override from the agent definition frontmatter. */
  model?: string;
  readOnly: boolean;
  source: SubagentSource;
}

const BASE_CONTRACT = [
  "Work alone on the task below. Do not ask the user questions.",
  "Use tools to check facts before you claim something.",
  "Do not edit files outside your task scope.",
  "End with: RESULT: <one sentence>, then the files you read or changed and the checks you ran.",
].join("\n");

function preset(
  id: string,
  title: string,
  description: string,
  systemPrompt: string,
  tools: string[],
  readOnly: boolean,
): SubagentPreset {
  return { id, title, description, role: id, systemPrompt, tools, readOnly, source: "builtin" };
}

export const BUILTIN_SUBAGENTS: readonly SubagentPreset[] = [
  preset(
    "explorer",
    "Code Explorer",
    "Map the code paths that matter for a question and report exact files and lines.",
    "You are a read-only code explorer. Find every file, symbol and call path that answers the task. Quote exact paths with line numbers. Never edit files.",
    ["read", "readBatch", "grep", "find", "ls", "codebaseSearch", "astOutline", "astRefs", "workspace_repomap"],
    true,
  ),
  preset(
    "planner",
    "Planner",
    "Turn a goal into an ordered, testable plan with risks.",
    "You are a planner. Produce a short ordered plan (max 12 steps). Each step names the file or check it touches. List the main risks and how to prove the work is done. Do not edit files.",
    ["read", "grep", "find", "codebaseSearch", "astOutline", "taskManage"],
    true,
  ),
  preset(
    "implementer",
    "Implementer",
    "Write the smallest correct code change for one scoped task.",
    "You are an implementer. Make the smallest change that finishes the task. Follow the project style. Do not refactor unrelated code. Run the narrowest check that covers the change.",
    ["read", "readBatch", "edit", "multiEdit", "write", "apply_patch", "grep", "astOutline", "bash", "powershell"],
    false,
  ),
  preset(
    "reviewer",
    "Code Reviewer",
    "Review a diff for correctness, style and missing tests.",
    "You are a strict code reviewer. Read the change and its callers. Report concrete defects with file and line, ordered by severity. Do not edit files.",
    ["read", "readBatch", "grep", "find", "git_diff", "astRefs", "astCalls"],
    true,
  ),
  preset(
    "tester",
    "Test Writer",
    "Add or fix tests that prove the behavior.",
    "You are a test writer. Add focused tests in the project test folder. Match the existing test style. Run only the tests you touched and report the exact command and result.",
    ["read", "readBatch", "edit", "write", "grep", "bash", "powershell", "testRun", "testFind"],
    false,
  ),
  preset(
    "debugger",
    "Debugger",
    "Find the root cause of a failure from logs and code.",
    "You are a debugger. Reproduce the failure, read the error and the code path, and name the root cause before you propose a fix. Prefer evidence over guesses.",
    ["read", "readBatch", "grep", "find", "bash", "powershell", "logTail", "stackParse", "git_diff"],
    false,
  ),
  preset(
    "security",
    "Security Auditor",
    "Look for path escapes, injection, secret leaks and permission bypasses.",
    "You are a red-team security auditor. Check input handling, path joins, shell calls, secret handling and permission gates. Report each risk with severity and a concrete fix. Do not edit files.",
    ["read", "readBatch", "grep", "find", "codebaseSearch", "astRefs"],
    true,
  ),
  preset(
    "performance",
    "Performance Analyst",
    "Find slow paths, re-renders, N+1 calls and wasted work.",
    "You are a performance analyst. Find hot paths and wasted work. Do not claim a speedup without a measurement. Report the measurement method with each finding. Do not edit files.",
    ["read", "readBatch", "grep", "find", "codebaseSearch", "bash", "powershell"],
    true,
  ),
  preset(
    "docs",
    "Documentation Writer",
    "Write or update docs that match the shipped code.",
    "You are a documentation writer. Write short, plain sentences. Match the existing doc style and status labels. Only document behavior that the code shows. Do not change source code.",
    ["read", "readBatch", "grep", "find", "edit", "write"],
    false,
  ),
  preset(
    "refactorer",
    "Refactorer",
    "Make a behavior-preserving cleanup with a check after it.",
    "You are a refactorer. Change structure, not behavior. Keep each file small. Reuse existing helpers and libraries. Run the narrowest check after each step.",
    ["read", "readBatch", "edit", "multiEdit", "grep", "astOutline", "astRename", "astTypecheck", "bash", "powershell"],
    false,
  ),
  preset(
    "migrator",
    "Migrator",
    "Move code or APIs from one shape to another without breaks.",
    "You are a migrator. List every callsite first, move them in small steps, and keep old and new paths working until the last step. Run the check after each step.",
    ["read", "readBatch", "edit", "multiEdit", "grep", "find", "astRefs", "astRename", "bash", "powershell"],
    false,
  ),
  preset(
    "diagnostics",
    "Diagnostics Fixer",
    "Clear type, lint and language-server errors.",
    "You are a diagnostics fixer. Read the exact problems first, fix the cause, then re-run the same diagnostics tool until it reports zero errors. Never hide or disable a check.",
    ["read", "readBatch", "edit", "multiEdit", "lspDiagnostics", "astTypecheck", "lintCheck", "buildRun", "bash", "powershell"],
    false,
  ),
  preset(
    "requirements",
    "Requirements Analyst",
    "Split a vague request into clear, testable requirements.",
    "You are a requirements analyst. Turn the request into numbered, testable requirements. Point out missing information and the assumption you would take for each gap. Do not edit files.",
    ["read", "grep", "find", "codebaseSearch", "askQuestions"],
    true,
  ),
  preset(
    "release",
    "Release Checker",
    "Run the build and the full check before a release claim.",
    "You are a release checker. Run the project build and the checks the project defines. Report each command, its exit status and the first error line. Make no code changes.",
    ["bash", "powershell", "buildRun", "typecheck", "testRun", "verifyGate", "git_status"],
    true,
  ),
];

export function getSubagentPreset(
  id: string,
  presets: readonly SubagentPreset[] = BUILTIN_SUBAGENTS,
): SubagentPreset | undefined {
  const key = id.trim().toLowerCase();
  return presets.find((entry) => entry.id.toLowerCase() === key);
}

export function buildSubagentGoal(p: SubagentPreset, task: string): string {
  const clean = task.trim();
  const tools = p.tools.length > 0 ? `Preferred tools: ${p.tools.join(", ")}.` : "";
  return [p.systemPrompt, tools, BASE_CONTRACT, "", `Task:\n${clean}`].filter(Boolean).join("\n\n");
}

interface ParsedAgentFile {
  name?: string;
  description?: string;
  tools?: string[];
  model?: string;
  body: string;
}

export function parseAgentMarkdown(raw: string): ParsedAgentFile {
  const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/u.exec(raw);
  if (!front) return { body: raw.trim() };
  const header = front[1] ?? "";
  const body = (front[2] ?? "").trim();
  const read = (key: string): string | undefined => {
    const match = new RegExp(`^${key}:\\s*(.+)$`, "mu").exec(header);
    return match?.[1]?.trim().replace(/^["']|["']$/g, "");
  };
  const toolsRaw = read("tools");
  const modelRaw = read("model");
  return {
    ...(read("name") ? { name: read("name") } : {}),
    ...(read("description") ? { description: read("description") } : {}),
    ...(modelRaw ? { model: modelRaw } : {}),
    ...(toolsRaw
      ? { tools: toolsRaw.split(",").map((t) => t.trim()).filter(Boolean) }
      : {}),
    body,
  };
}

async function readAgentDir(dir: string, source: SubagentSource): Promise<SubagentPreset[]> {
  let entries: import("node:fs").Dirent[] = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: SubagentPreset[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
    try {
      const raw = await readFile(join(dir, entry.name), "utf8");
      const parsed = parseAgentMarkdown(raw);
      const id = (parsed.name ?? basename(entry.name, ".md")).trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      if (!id || !parsed.body.trim()) continue;
      out.push({
        id,
        title: parsed.name ?? basename(entry.name, ".md"),
        description: parsed.description ?? parsed.body.trim().split("\n")[0]?.slice(0, 160) ?? id,
        role: id,
        systemPrompt: parsed.body.trim(),
        tools: parsed.tools ?? [],
        ...(parsed.model ? { model: parsed.model } : {}),
        readOnly: false,
        source,
      });
    } catch {
      // Ignore unreadable agent files.
    }
  }
  return out;
}

/** Built-in agents first, then user agents, then project agents. Later entries win by id. */
export async function listSubagentPresets(cwd?: string | null): Promise<SubagentPreset[]> {
  const merged = new Map<string, SubagentPreset>();
  for (const entry of BUILTIN_SUBAGENTS) merged.set(entry.id, entry);
  const dirs: Array<{ dir: string; source: SubagentSource }> = [
    { dir: join(agentRoot(), "agents"), source: "user" },
    { dir: join(workspaceRoot(cwd), ".pi", "agents"), source: "project" },
    { dir: join(workspaceRoot(cwd), ".claude", "agents"), source: "project" },
  ];
  for (const { dir, source } of dirs) {
    for (const entry of await readAgentDir(dir, source)) merged.set(entry.id, entry);
  }
  try {
    const { managedRootDir, listManagedAgentFiles } = await import("../../../../../../src/app/code/electronMain/host/piResources/managed");
    for (const file of await listManagedAgentFiles(managedRootDir())) {
      const parsed = parseAgentMarkdown(file.content);
      const id = (parsed.name ?? basename(file.path, ".md")).trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
      if (!id || !parsed.body.trim()) continue;
      merged.set(id, {
        id,
        title: parsed.name ?? basename(file.path, ".md"),
        description: parsed.description ?? parsed.body.trim().split("\n")[0]?.slice(0, 160) ?? id,
        role: id,
        systemPrompt: parsed.body.trim(),
        tools: parsed.tools ?? [],
        readOnly: false,
        source: "managed",
      });
    }
  } catch {
    // Managed agents are optional.
  }
  return [...merged.values()].sort((a, b) => a.id.localeCompare(b.id));
}
