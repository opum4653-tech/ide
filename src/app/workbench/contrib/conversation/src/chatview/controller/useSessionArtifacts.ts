/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { invoke } from "@app/platform/electron-api";
import type { ChatMessage } from "@app/ui-state/session-store";
import { collectSessionArtifacts, type SessionArtifact } from "@/lib/agent/sessionArtifacts";

interface SnapshotArtifactEntry {
  path: string;
  name: string;
  revisions: number;
  tools: string[];
  lastTouchedAt: number;
}

export function useSessionArtifacts({
  sessionId,
  messages,
  messagesRef,
  artifactVersion,
}: {
  sessionId: string | null;
  messages: ChatMessage[];
  messagesRef: MutableRefObject<ChatMessage[]>;
  artifactVersion: number;
}): SessionArtifact[] {
  const [snapshotArtifacts, setSnapshotArtifacts] = useState<SnapshotArtifactEntry[]>([]);
  const prevArtifactSessionRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (prevArtifactSessionRef.current !== sessionId) {
      prevArtifactSessionRef.current = sessionId;
      setSnapshotArtifacts([]);
    }
    if (!sessionId) return;
    void invoke<{ artifacts?: SnapshotArtifactEntry[] }>("artifacts:index", { sessionId })
      .then((result) => {
        if (!cancelled) setSnapshotArtifacts(Array.isArray(result?.artifacts) ? result.artifacts : []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sessionId, artifactVersion]);

  const artifactFingerprint = useMemo(() => {
    let lastToolKey = "";
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role !== "assistant") continue;
      for (let j = m.parts.length - 1; j >= 0; j--) {
        const p = m.parts[j];
        if (p.kind === "tool_call") {
          lastToolKey = `${m.parts.length}:${p.toolCall.toolCallId}:${p.toolCall.status}`;
          break;
        }
      }
      if (lastToolKey) break;
    }
    return `${messages.length}|${lastToolKey}`;
  }, [messages]);

  messagesRef.current = messages;

  return useMemo(() => {
    const transcriptArtifacts = collectSessionArtifacts(messagesRef.current);
    const seen = new Set(transcriptArtifacts.map((a) => a.path.replace(/\\/g, "/").toLowerCase()));
    const fromSnapshots = snapshotArtifacts
      .filter((entry) => !seen.has(entry.path.replace(/\\/g, "/").toLowerCase()))
      .map((entry) => ({
        id: `snapshot:${entry.path}`,
        path: entry.path,
        kind: "file" as const,
        title: entry.name,
        toolCallId: "",
        status: "completed" as const,
      }));
    return [...transcriptArtifacts, ...fromSnapshots];
  }, [artifactFingerprint, snapshotArtifacts, messagesRef]);
}
