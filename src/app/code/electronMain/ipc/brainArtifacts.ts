/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { brainDir } from "@app/storage";
import { approveOpenPaths } from "./savePathApproval";

export interface BrainArtifactSummary {
  name: string;
  path: string;
  kind: "plan" | "task" | "walkthrough" | "artifact";
  title: string;
  bytes: number;
  updatedAt: string;
  sessionId: string;
}

function isWithinDir(rootDir: string, candidate: string): boolean {
  const root = resolve(rootDir);
  const resolved = resolve(candidate);
  const rel = relative(root, resolved);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function isWithinBrainRoot(candidate: string, sessionId?: string): boolean {
  return isWithinDir(sessionId ? brainDir(sessionId) : brainDir(), candidate);
}

function classifyBrainArtifact(name: string): BrainArtifactSummary["kind"] {
  const lower = name.toLowerCase();
  if (lower === "implementation_plan.md" || lower === "plan.md") return "plan";
  if (lower === "task.md") return "task";
  if (lower === "walkthrough.md") return "walkthrough";
  return "artifact";
}

function extractTitle(name: string, content: string): string {
  const heading = /^\s*#\s+(.+)$/m.exec(content);
  if (heading?.[1]?.trim()) return heading[1].trim();
  const kind = classifyBrainArtifact(name);
  if (kind === "plan") return "Implementation Plan";
  if (kind === "task") return "Task Checklist";
  if (kind === "walkthrough") return "Walkthrough";
  return name;
}

export async function listBrainArtifacts(sessionId: string): Promise<BrainArtifactSummary[]> {
  const dir = brainDir(sessionId);
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir);
  const results: BrainArtifactSummary[] = [];
  for (const entry of entries) {
    if (entry === "planMeta.json") continue;
    const fullPath = join(dir, entry);
    const info = await stat(fullPath).catch(() => null);
    if (!info || !info.isFile()) continue;
    if (!/\.(md|txt|json|html?|svg)$/i.test(entry)) continue;
    const raw = await readFile(fullPath, "utf8").catch(() => "");
    results.push({
      name: entry,
      path: fullPath,
      kind: classifyBrainArtifact(entry),
      title: extractTitle(entry, raw),
      bytes: info.size,
      updatedAt: info.mtime.toISOString(),
      sessionId,
    });
  }
  approveOpenPaths(results.map((r) => r.path));
  return results;
}

export async function readBrainArtifact(
  filePath: string,
  sessionId?: string,
): Promise<{ path: string; name: string; kind: BrainArtifactSummary["kind"]; title: string; content: string }> {
  const candidate = isAbsolute(filePath)
    ? resolve(filePath)
    : sessionId
      ? resolve(brainDir(sessionId), filePath)
      : "";
  if (!candidate || !isWithinBrainRoot(candidate, sessionId)) {
    throw new Error(`Path is outside per-session brain directory: ${filePath}`);
  }
  const content = await readFile(candidate, "utf8");
  approveOpenPaths([candidate]);
  const name = basename(candidate);
  return {
    path: candidate,
    name,
    kind: classifyBrainArtifact(name),
    title: extractTitle(name, content),
    content,
  };
}

export async function saveBrainArtifact(
  filePath: string,
  content: string,
  sessionId?: string,
): Promise<{ ok: true; path: string }> {
  const resolved = resolve(filePath);
  if (!isWithinBrainRoot(resolved, sessionId)) {
    throw new Error(`Path is outside per-session brain directory: ${filePath}`);
  }
  await mkdir(resolve(resolved, ".."), { recursive: true });
  await writeFile(resolved, content, "utf8");
  approveOpenPaths([resolved]);
  return { ok: true, path: resolved };
}
