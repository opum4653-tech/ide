/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo } from "react";
import { Check, Circle, ExternalLink, X } from "lucide-react";
import { Spinner } from "@app/primitives";
import type { ToolCallView } from "@app/state/sessionStore";
import { useSubagentStore, type SubagentRuntime } from "@app/state/subagentStore";
import { getRendererPluginRuntime } from "@/lib/runtime/rendererPluginRuntime";
import {
  extractSubagentResult,
  mergeSubagentWorkers,
  normalizeSubagentStatus,
  parseSubagentSpec,
  type SubagentWorker,
} from "../controller/tool/subagent";

interface RendererSessionsService {
  list?: {
    getSnapshot?: () => {
      subagentsByParent?: Record<
        string,
        { entries?: Array<{ kind?: string; id?: string; mode?: string }> }
      >;
    };
  };
  openSubagent?: (
    address: { parentSessionId: string; childSessionId: string; mode: "one-shot" | "continuable" },
    options?: { loadConversation?: boolean },
  ) => void;
}

function openChildSession(parentSessionId: string, childSessionId: string): void {
  const runtime = getRendererPluginRuntime();
  const sessions = runtime?.context.get("sessions") as RendererSessionsService | undefined;
  const snapshot = sessions?.list?.getSnapshot?.();
  const entry = snapshot?.subagentsByParent?.[parentSessionId]?.entries?.find(
    (candidate) => candidate.kind === "child" && candidate.id === childSessionId,
  );
  const mode = entry?.mode === "continuable" ? "continuable" : "one-shot";
  if (sessions?.openSubagent) {
    sessions.openSubagent({ parentSessionId, childSessionId, mode }, { loadConversation: false });
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("app:background-open-session", {
        detail: { sessionId: childSessionId },
      }),
    );
  }
}

function formatDuration(ms: number | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function formatTokens(tokens: number | undefined): string {
  if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return "";
  if (tokens < 1000) return `${tokens} tokens`;
  return `${(tokens / 1000).toFixed(1)}k tokens`;
}

function clipOutput(text: string | undefined, max = 600): string {
  if (!text) return "";
  const clean = text.trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).trimEnd()}…`;
}

function WorkerGlyph({ status }: { status: string | undefined }) {
  const normalized = normalizeSubagentStatus(status);
  if (normalized.key === "running") return <Spinner size={11} label="Running" />;
  if (normalized.key === "completed") return <Check size={12} strokeWidth={2} aria-hidden="true" />;
  if (normalized.key === "failed" || normalized.key === "cancelled") {
    return <X size={12} strokeWidth={2} aria-hidden="true" />;
  }
  return <Circle size={9} strokeWidth={1.75} aria-hidden="true" />;
}

function WorkerRows({
  workers,
  active,
  fallbackStatus,
}: {
  workers: readonly SubagentWorker[];
  active: boolean;
  fallbackStatus: string;
}) {
  return (
    <div className="subagent-card__workers">
      {workers.map((worker) => {
        const status = worker.status ?? (active ? "running" : fallbackStatus);
        const normalized = normalizeSubagentStatus(status);
        const output = clipOutput(worker.output, 420);
        return (
          <div
            key={worker.id}
            className={`subagent-card__worker subagent-card__worker--${normalized.key}`}
            data-testid={`subagent-worker-${worker.id}`}
          >
            <div className="subagent-card__worker-row">
              <span className="subagent-card__worker-glyph" aria-hidden="true">
                <WorkerGlyph status={status} />
              </span>
              <span className="subagent-card__worker-name">{worker.label}</span>
              {worker.goal && (
                <span className="subagent-card__worker-goal" title={worker.goal}>
                  {worker.goal}
                </span>
              )}
              <span className="subagent-card__worker-status">{normalized.label}</span>
            </div>
            {output && (
              <pre className="chat-card__output subagent-card__output">{output}</pre>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function SubagentToolBody({ tc }: { tc: ToolCallView }) {
  const live = useSubagentStore((s): SubagentRuntime | undefined => {
    for (const sessionMap of Object.values(s.bySession)) {
      const hit = sessionMap[tc.toolCallId];
      if (hit) return hit;
    }
    return undefined;
  });
  const parentSessionId = useSubagentStore((s) => {
    for (const [sessionId, sessionMap] of Object.entries(s.bySession)) {
      if (sessionMap[tc.toolCallId]) return sessionId;
    }
    return undefined;
  });

  const spec = useMemo(() => parseSubagentSpec(tc.kind, tc.rawInput), [tc.kind, tc.rawInput]);
  const result = useMemo(
    () => (tc.status === "in_progress" ? { workers: [] } : extractSubagentResult(tc)),
    [tc],
  );
  const workers = useMemo(
    () => mergeSubagentWorkers(spec.workers, result.workers),
    [spec.workers, result.workers],
  );

  const active = tc.status === "in_progress" || live?.status === "running";
  const failed = tc.status === "failed" || live?.status === "failed";
  const statusSource = live?.status ?? (active ? "running" : failed ? "failed" : tc.status);
  const status = normalizeSubagentStatus(statusSource);
  const durationMs = live?.durationMs ?? tc.durationMs;
  const workerCount = workers.length;
  const agentLabel = spec.agentName || live?.subagentType || "";
  const activityLine = active ? clipOutput(live?.output, 180) : "";
  const singleWorker = workers.length <= 1;
  const singleOutput =
    clipOutput(result.output || result.workers[0]?.output, 900) ||
    (!result.workers.length ? clipOutput(live?.output, 900) : "");
  const childSessionId = singleWorker ? live?.childSessionId : undefined;

  const metaItems: string[] = [];
  if (agentLabel) metaItems.push(agentLabel);
  if (workerCount > 1) metaItems.push(`${workerCount} subagents`);
  if (live?.turnCount != null && live.turnCount > 0) metaItems.push(`${live.turnCount} turns`);
  if (live?.toolCallCount != null && live.toolCallCount > 0) {
    metaItems.push(`${live.toolCallCount} tools`);
  }
  const tokenText = formatTokens(live?.tokensUsed);
  if (tokenText) metaItems.push(tokenText);
  const durationText = formatDuration(durationMs);
  if (durationText) metaItems.push(durationText);

  const rawTexts = (tc.content ?? [])
    .filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text.trim())
    .filter((text) => text.length > 0 && text !== "{}");

  const hasStructuredBody =
    Boolean(spec.description) ||
    workers.length > 0 ||
    Boolean(agentLabel) ||
    Boolean(live) ||
    singleOutput.length > 0 ||
    rawTexts.length === 0;

  if (!hasStructuredBody) {
    return (
      <div className="subagent-card">
        {rawTexts.map((text, index) => (
          <pre key={index} className="chat-card__output">
            {clipOutput(text, 2000)}
          </pre>
        ))}
      </div>
    );
  }

  return (
    <div className="subagent-card">
      <div className="subagent-card__summary">
        <span className="subagent-card__meta">
          <span>Status</span>
          <strong>{status.label}</strong>
        </span>
        {metaItems.map((item) => (
          <span key={item} className="subagent-card__meta">{item}</span>
        ))}
        {childSessionId && parentSessionId && (
          <button
            type="button"
            className="subagent-card__worker-open"
            onClick={() => openChildSession(parentSessionId, childSessionId)}
            title="Open subagent chat"
          >
            <ExternalLink size={11} strokeWidth={1.75} aria-hidden="true" />
            <span>Open chat</span>
          </button>
        )}
      </div>
      {activityLine && (
        <div className="subagent-card__activity" data-testid="subagent-current-activity">
          <Spinner size={11} label="Working" />
          <span>{activityLine}</span>
        </div>
      )}
      {workerCount > 1 ? (
        <WorkerRows workers={workers} active={active} fallbackStatus={statusSource} />
      ) : singleOutput ? (
        <pre className="chat-card__output subagent-card__output">{singleOutput}</pre>
      ) : rawTexts.length > 0 ? (
        rawTexts.map((text, index) => (
          <pre key={index} className="chat-card__output subagent-card__output">
            {clipOutput(text, 900)}
          </pre>
        ))
      ) : null}
    </div>
  );
}
