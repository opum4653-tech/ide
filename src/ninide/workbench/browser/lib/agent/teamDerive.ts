/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ChatMessage } from "@ninide/ui-state/session-store";

export interface TeamInfo {
   
  id: string;
   
  teamId: string;
   
  members: string[];
   
  createdAt?: number;
   
  status: "in_progress" | "completed" | "failed";
}

export function deriveTeams(messages: ChatMessage[]): TeamInfo[] {
  const seen = new Set<string>();
  const out: TeamInfo[] = [];
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.kind !== "tool_call") continue;
      const tc = p.toolCall;
      if (!isCreateTeamTool(tc)) continue;
      if (seen.has(tc.toolCallId)) continue;
      seen.add(tc.toolCallId);
      const info = parseTeamFromToolCall(tc);
      if (info) out.push(info);
    }
  }
  return out;
}

export function isCreateTeamTool(tc: {
  kind: string;
  title: string;
  toolCallId: string;
  rawInput?: unknown;
}): boolean {
  const k = (tc.kind || "").toLowerCase();
   
  if (k === "create_team" || k === "team_create" || k === "ninide__create_team") return true;
  const title = (tc.title || "").toLowerCase();
  if (title.includes("create_team") || title.includes("\u521b\u5efa\u56e2\u961f")) return true;
  if (tc.rawInput && typeof tc.rawInput === "object") {
    const obj = tc.rawInput as Record<string, unknown>;
    if ("team_id" in obj && "members" in obj) return true;
  }
  return false;
}

function parseTeamFromToolCall(tc: {
  toolCallId: string;
  rawInput?: unknown;
  status: "in_progress" | "completed" | "failed";
}): TeamInfo | null {
  const raw = tc.rawInput as Record<string, unknown> | undefined;
  if (!raw) return null;
  const teamId = typeof raw.team_id === "string" ? raw.team_id : "";
  const membersRaw = raw.members;
  let members: string[] = [];
  if (Array.isArray(membersRaw)) {
    members = membersRaw
      .map((mm) => {
        if (typeof mm === "string") return mm;
        if (mm && typeof mm === "object") {
          const obj = mm as Record<string, unknown>;
          return typeof obj.name === "string" ? obj.name : "";
        }
        return "";
      })
      .filter((s) => s.length > 0);
  }
  return {
    id: tc.toolCallId,
    teamId,
    members,
    status: tc.status,
  };
}

export function teamStats(teams: TeamInfo[]): {
  teamCount: number;
  memberCount: number;
} {
  return {
    teamCount: teams.length,
    memberCount: teams.reduce((sum, t) => sum + t.members.length, 0),
  };
}
