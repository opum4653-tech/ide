/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createRendererLogger } from "@ninide/logging-renderer";
import { useSessionsStore } from "@/stores/sessionsStore";

export { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "@/lib/agent/personaMarkers";

export const ACTIVE_SESSION_STORAGE_KEY = "ninide.active-session";

export type PersistedActiveSession = { sessionId: string; cwd: string };

export function readPersistedActiveSession(): PersistedActiveSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.sessionId === "string" && typeof parsed.cwd === "string") {
      return parsed as PersistedActiveSession;
    }
  } catch {}
  return null;
}

export function deriveTitle(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "New Chat";

  const stripped = trimmed
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*`>~_]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const source = stripped || trimmed;
  if (source.length <= 20) return source;
  const head = source.slice(0, 20);
  const boundary = Math.max(
    head.lastIndexOf(" "),
    head.lastIndexOf(","),
    head.lastIndexOf("\uff0c"),
    head.lastIndexOf("\u3002"),
    head.lastIndexOf(";"),
    head.lastIndexOf("\uff1b"),
  );
  return `${boundary >= 10 ? head.slice(0, boundary) : head}…`;
}

function isStreamDebugEnabled(): boolean {
  return typeof window !== "undefined" && (window.localStorage?.getItem("ninide.stream.debug") === "1");
}

export const STREAM_DEBUG = isStreamDebugEnabled();

export const appLogger = createRendererLogger({ devMode: false, name: "ninide-app" });

export function isPlaceholderTitle(title?: string | null): boolean {
  if (!title) return true;
  return /^(New Chat|Forked Chat|Untitled Chat|NinIDE|Pi \u4f1a\u8bdd|\u65b0\u4f1a\u8bdd|\u5206\u53c9\u4f1a\u8bdd|\u672a\u547d\u540d\u4f1a\u8bdd)$/i.test(title);
}

export function extractMarkdownBody(raw: string): string {
  const idx = raw.indexOf("\n\n");
  return idx === -1 ? raw : raw.slice(idx + 2);
}

export function lookupSessionTitle(sessionId: string): string | undefined {
  const s = useSessionsStore.getState();
  const inTasks = s.independent.find((x) => x.sessionId === sessionId);
  if (inTasks) return inTasks.title;
  for (const cwd of Object.keys(s.workspaceSessions)) {
    const hit = s.workspaceSessions[cwd].find((x) => x.sessionId === sessionId);
    if (hit) return hit.title;
  }
  return undefined;
}
