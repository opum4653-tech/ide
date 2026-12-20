/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@app/platform/electron-api";

export interface BrainArtifactSummary {
  name: string;
  path: string;
  kind: "plan" | "task" | "walkthrough" | "artifact";
  title: string;
  bytes: number;
  updatedAt: string;
  sessionId: string;
}

export interface BrainArtifactDocument {
  path: string;
  name: string;
  kind: "plan" | "task" | "walkthrough" | "artifact";
  title: string;
  content: string;
}

export function isBrainArtifactPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/").toLowerCase();
  return /\/brain\/[^/]+\/.+$/.test(normalized);
}

export function classifyBrainDocument(filePath: string): BrainArtifactSummary["kind"] {
  const base = filePath.replace(/\\/g, "/").split("/").pop()?.toLowerCase() ?? "";
  if (base === "implementation_plan.md" || base === "plan.md") return "plan";
  if (base === "task.md") return "task";
  if (base === "walkthrough.md") return "walkthrough";
  return "artifact";
}

export function brainArtifactDisplayTitle(filePath: string, explicitTitle?: string): string {
  const kind = classifyBrainDocument(filePath);
  if (kind === "plan") return "Implementation Plan";
  if (kind === "task") return "Task Checklist";
  if (kind === "walkthrough") return "Walkthrough";
  const cleaned = explicitTitle?.trim();
  if (cleaned) return cleaned;
  const base = filePath.replace(/\\/g, "/").split("/").pop() ?? "Session Artifact";
  return base.replace(/\.[^.]+$/, "") || "Session Artifact";
}

export async function listBrainArtifacts(sessionId: string): Promise<BrainArtifactSummary[]> {
  if (!sessionId) return [];
  return invoke<BrainArtifactSummary[]>("artifacts:brain-list", { sessionId });
}

export async function readBrainArtifact(
  path: string,
  sessionId?: string,
): Promise<BrainArtifactDocument> {
  return invoke<BrainArtifactDocument>("artifacts:brain-read", {
    path,
    ...(sessionId ? { sessionId } : {}),
  });
}

export async function saveBrainArtifact(
  path: string,
  content: string,
): Promise<{ ok: true; path: string }> {
  return invoke<{ ok: true; path: string }>("artifacts:brain-save", { path, content });
}
