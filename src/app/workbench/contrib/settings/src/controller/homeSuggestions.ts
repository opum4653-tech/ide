/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  detectExternalHandoffs,
  type DetectedExternalHandoff,
  type ExternalAgentSourceId,
} from "@app/contract/ninsorAgentClient";

export type HomeInteractionMode = "chat" | "task";

export interface ExternalHandoffSuggestionItem {
  id: string;
  source: ExternalAgentSourceId;
  label: string;
  detail: string;
  handoff: DetectedExternalHandoff;
}

function repoBaseName(cwd?: string): string {
  const clean = (cwd ?? "").trim().replace(/[\\/]+$/, "");
  if (!clean) return "";
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

export function buildExternalHandoffSuggestions(
  handoffs: readonly DetectedExternalHandoff[],
): ExternalHandoffSuggestionItem[] {
  return handoffs.slice(0, 4).map((handoff) => {
    const repo = repoBaseName(handoff.cwd);
    const meta: string[] = [];
    if (handoff.skills.length > 0) {
      meta.push(`${handoff.skills.length} ${handoff.skills.length === 1 ? "skill" : "skills"}`);
    }
    if (handoff.rules.length > 0) {
      meta.push(`${handoff.rules.length} ${handoff.rules.length === 1 ? "rule" : "rules"}`);
    }
    if (handoff.mcpServers.length > 0) {
      meta.push(`${handoff.mcpServers.length} MCP`);
    }
    if (handoff.sessionSummary) {
      meta.push("Session handoff");
    }
    return {
      id: handoff.id,
      source: handoff.source,
      label: repo ? `Continue from ${handoff.label} · ${repo}` : `Import from ${handoff.label}`,
      detail: meta.join(" · ") || "Workspace config ready",
      handoff,
    };
  });
}

export function useExternalHandoffs(cwd: string | undefined): {
  handoffs: ExternalHandoffSuggestionItem[];
  refresh: () => void;
} {
  const [detected, setDetected] = useState<DetectedExternalHandoff[]>([]);
  const [nonce, setNonce] = useState(0);

  const refresh = useCallback(() => {
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const cleanCwd = (cwd ?? "").trim();
    void detectExternalHandoffs(cleanCwd || undefined)
      .then((items) => {
        if (active && Array.isArray(items)) {
          setDetected(items);
        }
      })
      .catch(() => {
        if (active) setDetected([]);
      });
    return () => {
      active = false;
    };
  }, [cwd, nonce]);

  const handoffs = useMemo(() => buildExternalHandoffSuggestions(detected), [detected]);
  return { handoffs, refresh };
}
