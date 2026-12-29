/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo } from "react";
import type { ToolCallView } from "@app/state/sessionStore";
import type { CommandOutputContent, DiffContent } from "@app/sharedTypes";
import { AlertTriangle, Wrench } from "lucide-react";
import {
  isTerminalToolKind,
  normalizeTerminalInvocation,
  unwrapToolOutputText,
} from "../controller/toolInvocation";
import { AnsiText } from "./AnsiText";
import { UnifiedChatCard } from "./UnifiedChatCardShell";
import { DiffView } from "./UnifiedChatCardTerminal";

interface ParsedBrowserSubagentPayload {
  goal?: string;
  url?: string;
  summary?: string;
  reasoningExcerpt?: string;
  steps?: Array<{ tool?: string; status?: string; summary?: string }>;
  consoleErrors?: unknown[];
  failedRequests?: unknown[];
  screenshotPath?: string;
}

function parseBrowserSubagentPayload(tc: ToolCallView, texts: ReadonlyArray<{ text: string }>): ParsedBrowserSubagentPayload | null {
  if ((tc.kind || "").toLowerCase() !== "browseragent") return null;
  for (let i = texts.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(texts[i]!.text) as ParsedBrowserSubagentPayload;
      if (parsed && typeof parsed === "object" && (typeof parsed.summary === "string" || Array.isArray(parsed.steps))) {
        return parsed;
      }
    } catch {
      // ignore non-json chunks
    }
  }
  return null;
}

function stripInternalToolTags(text: string): string {
  return text.replace(/\n?<toolRecoveryHint\b[^>]*>[\s\S]*?<\/toolRecoveryHint>\s*/gi, "").trim();
}

export function extractErrorMessage(tc: ToolCallView): string {
  const texts = tc.content.filter((c) => c.type === "text") as Array<{ type: "text"; text: string }>;
  for (const t of texts) {
    const txt = stripInternalToolTags(t.text);
    if (!txt) continue;
    const m = txt.match(/^(?:Error|apply_patch failed|apply_command failed|apply_patch: |TypeError|RangeError|SyntaxError)[:\uff1a]\s*(.+)$/m);
    if (m) return m[1].trim().split("\n")[0];
    const ec = txt.match(/exit (?:code )?(\d+)/);
    if (ec) return `Process exited with code ${ec[1]}`;
  }
  for (const t of texts) {
    const first = stripInternalToolTags(t.text).split("\n").find((line) => line.trim());
    if (first) return first.slice(0, 240);
  }
  return "Tool call failed (no detailed error information)";
}

function formatPartialToolText(rawResult: unknown): string {
  if (rawResult == null) return "";
  if (typeof rawResult === "string") {
    const t = rawResult.trim();
    return t === "{}" ? "" : t;
  }
  if (typeof rawResult === "object" && !Array.isArray(rawResult)) {
    const obj = rawResult as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 0) return "";
    if (keys.every((k) => k === "status" || k === "tool" || k === "phase")) {
      return "";
    }
    if (typeof obj.text === "string" && obj.text.trim()) return obj.text.trim();
    if (typeof obj.progress === "string" && obj.progress.trim()) return obj.progress.trim();
    if (Array.isArray(obj.content)) {
      const extracted = obj.content
        .filter((item): item is { type?: unknown; text?: unknown } => Boolean(item && typeof item === "object"))
        .filter((item) => item.type === "text" && typeof item.text === "string" && item.text.trim().length > 0)
        .map((item) => item.text as string)
        .join("\n")
        .trim();
      if (extracted) return extracted;
    }
  }
  try {
    const s = JSON.stringify(rawResult, null, 2);
    return s === "{}" || s === "[]" ? "" : s;
  } catch {
    return String(rawResult);
  }
}

function StreamingToolOutput({ tc }: { tc: ToolCallView }) {
  const preview = formatPartialToolText(tc.partialResult);
  if (!preview) return null;

  if ((tc.kind || "").toLowerCase() === "browseragent") {
    const lines = preview.split("\n");
    const stepLines = lines
      .map((l) => l.match(/^-\s+\[(running|completed|failed)\]\s+([^:]+):\s*(.*)$/))
      .filter((m): m is RegExpMatchArray => Boolean(m));
    const thinkingLine = lines.find((l) => l.startsWith("Thinking:"))?.slice(9).trim();
    if (stepLines.length > 0 || thinkingLine) {
      return (
        <>
          {thinkingLine && <div className="chat-card__prose">{thinkingLine}</div>}
          {stepLines.length > 0 && (
            <div className="chat-card__nested-list">
              {stepLines.map((m, idx) => (
                <UnifiedChatCard
                  key={`${m[2]}-${idx}`}
                  kind="tool"
                  icon={<Wrench size={12} strokeWidth={1.8} />}
                  verb={m[2]!}
                  target={m[3] || ""}
                  active={m[1] === "running"}
                  failed={m[1] === "failed"}
                  expanded={false}
                  collapsible={false}
                  nested
                />
              ))}
            </div>
          )}
        </>
      );
    }
  }

  return <pre className="chat-card__output"><AnsiText text={preview} /></pre>;
}

function FailedToolCallError({ tc }: { tc: ToolCallView }) {
  const message = extractErrorMessage(tc);
  return (
    <div className="tool-detail__error" role="alert" aria-live="polite">
      <div className="tool-detail__error-head">
        <AlertTriangle className="tool-detail__error-icon" aria-hidden="true" size={14} />
        <span className="tool-detail__error-label">Execution failed</span>
      </div>
      <pre className="tool-detail__error-msg">{message}</pre>
    </div>
  );
}

function ApplyPatchBody({
  tc,
  onOpenPath,
}: {
  tc: ToolCallView;
  onOpenPath?: (path: string) => void;
}) {
  const raw = (tc.rawInput ?? {}) as { file_path?: unknown; hunks?: unknown };
  const filePath = typeof raw.file_path === "string" ? raw.file_path : "";
  const hunks = typeof raw.hunks === "number" ? raw.hunks : null;
  if (!filePath && hunks == null) return null;
  return (
    <div className="apply-patch-body">
      {filePath && (
        <button
          type="button"
          className="diff__path diff__path--clickable"
          onClick={() => onOpenPath?.(filePath)}
          title={`Open: ${filePath}`}
        >
          {filePath}
        </button>
      )}
      {hunks != null && (
        <div className="apply-patch-body__stats">
          <span className="apply-patch-body__hunks">
            {hunks === 1 ? "1 hunk" : `${hunks} hunks`}
          </span>
        </div>
      )}
    </div>
  );
}

function ApplyCommandBody({ tc }: { tc: ToolCallView }) {
  const raw = (tc.rawInput ?? {}) as {
    command?: unknown;
    exit_code?: unknown;
    duration_ms?: unknown;
  };
  const command = typeof raw.command === "string" ? raw.command : "";
  const exitCode = typeof raw.exit_code === "number" ? raw.exit_code : null;
  const duration = typeof raw.duration_ms === "number" ? raw.duration_ms : null;
  if (!command && exitCode == null) return null;
  return (
    <div className="apply-command-body">
      {command && (
        <pre className="toolcall__cmd-line">
          <span className="toolcall__prompt">$</span>
          {command}
        </pre>
      )}
      <div className="apply-command-body__meta">
        {exitCode != null && (
          <span
            className={
              "apply-command-body__exit apply-command-body__exit--" +
              (exitCode === 0 ? "ok" : "fail")
            }
          >
            exit {exitCode}
          </span>
        )}
        {duration != null && (
          <span className="apply-command-body__duration">
            {duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(2)}s`}
          </span>
        )}
      </div>
    </div>
  );
}

function StructuredInputPreview({ rawInput }: { rawInput: unknown }) {
  if (typeof rawInput === "string") {
    return <pre className="chat-card__output">{rawInput}</pre>;
  }
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    return <pre className="chat-card__output">{JSON.stringify(rawInput, null, 2)}</pre>;
  }
  const entries = Object.entries(rawInput as Record<string, unknown>).filter(
    ([, val]) => val !== undefined && val !== null && val !== "",
  );
  if (entries.length === 0) return null;
  return (
    <dl className="tool-detail__kv">
      {entries.map(([key, val]) => (
        <div key={key} className="tool-detail__kv-row">
          <dt className="tool-detail__kv-key">{key}</dt>
          <dd className="tool-detail__kv-val">
            {typeof val === "string" || typeof val === "number" || typeof val === "boolean"
              ? String(val)
              : JSON.stringify(val)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ToolCallDetailBody({
  tc,
  onOpenPath,
}: {
  tc: ToolCallView;
  onOpenPath?: (path: string) => void;
}) {
  const diffs = tc.content.filter((c): c is DiffContent => c.type === "diff");
  const cmd = tc.content.find((c) => c.type === "command_output") as
    | CommandOutputContent
    | undefined;
  const isTerminal = isTerminalToolKind(tc.kind);
  const terminalInfo = isTerminal ? normalizeTerminalInvocation(tc) : null;
  const texts = tc.content
    .filter((c) => c.type === "text")
    .map((c) => ({ type: "text" as const, text: stripInternalToolTags((c as { text: string }).text) }))
    .filter((c) => {
      const trimmed = c.text.trim();
      return trimmed.length > 0 && trimmed !== "{}";
    });
  const failedErrorSummary = tc.status === "failed" ? extractErrorMessage(tc).trim() : "";
  const visibleTexts =
    failedErrorSummary
      ? texts.filter((t) => {
          const clean = t.text.trim();
          return clean !== failedErrorSummary && !failedErrorSummary.startsWith(clean);
        })
      : texts;
  const browserResult = useMemo(() => parseBrowserSubagentPayload(tc, texts), [tc, texts]);
  const rawInputObj =
    tc.rawInput && typeof tc.rawInput === "object" && !Array.isArray(tc.rawInput)
      ? (tc.rawInput as Record<string, unknown>)
      : undefined;
  const actionRisk =
    !isTerminal &&
    (rawInputObj?.securityRisk === "medium" || rawInputObj?.securityRisk === "high")
      ? rawInputObj.securityRisk
      : undefined;
  const actionRiskReason =
    typeof rawInputObj?.securityReason === "string" && rawInputObj.securityReason.trim()
      ? rawInputObj.securityReason.trim()
      : undefined;

  return (
    <div className="tool-detail">
      {actionRisk && (
        <div className="chat-card__risks" data-testid="tool-security-risk-badge">
          <span
            className={actionRisk === "high" ? "cmd-risk cmd-risk--high" : "cmd-risk cmd-risk--medium"}
            title={actionRiskReason}
          >
            <AlertTriangle size={12} aria-hidden="true" />
            {actionRisk === "high" ? "High risk" : "Medium risk"}
            {actionRiskReason ? `: ${actionRiskReason}` : ""}
          </span>
        </div>
      )}
      {diffs.map((d, idx) => (
        <DiffView
          key={`${d.diff.path || "diff"}-${idx}`}
          diff={d.diff}
          onOpenPath={onOpenPath}
        />
      ))}
      {terminalInfo && !cmd && (
        <div className="toolcall__cmd">
          {terminalInfo.presentedCommand && (
            <pre className="toolcall__cmd-line">
              <span className="toolcall__prompt">{terminalInfo.language === "powershell" ? "PS>" : "$"}</span>
              {terminalInfo.presentedCommand}
            </pre>
          )}
          {terminalInfo.outputText && (
            <pre className="chat-card__output">
              <AnsiText text={terminalInfo.outputText} />
            </pre>
          )}
        </div>
      )}
      {cmd && (
        <div className="toolcall__cmd">
          {cmd.command && (
            <pre className="toolcall__cmd-line">
              <span className="toolcall__prompt">$</span>
              {cmd.command}
            </pre>
          )}
          {cmd.output && (
            <pre className="chat-card__output">
              <AnsiText text={unwrapToolOutputText(cmd.output)} />
            </pre>
          )}
        </div>
      )}
      {tc.partial === true && tc.status !== "failed" && !terminalInfo && (
        <StreamingToolOutput tc={tc} />
      )}
      {tc.status === "failed" && <FailedToolCallError tc={tc} />}
      {!terminalInfo && browserResult ? (
        <>
          {browserResult.reasoningExcerpt && (
            <pre className="chat-card__output">{browserResult.reasoningExcerpt}</pre>
          )}
          {browserResult.summary && (
            <pre className="chat-card__output">{browserResult.summary}</pre>
          )}
          {Array.isArray(browserResult.steps) && browserResult.steps.length > 0 && (
            <div className="chat-card__nested-list">
              {browserResult.steps.map((step, idx) => (
                <UnifiedChatCard
                  key={`${step.tool ?? "step"}-${idx}`}
                  kind="tool"
                  icon={<Wrench size={12} strokeWidth={1.8} />}
                  verb={step.tool ?? "step"}
                  target={step.summary ?? ""}
                  failed={step.status === "failed"}
                  expanded={false}
                  collapsible={false}
                  nested
                />
              ))}
            </div>
          )}
        </>
      ) : (
        !terminalInfo && visibleTexts.map((t, i) => (
          <pre key={i} className="chat-card__output">
            <AnsiText text={unwrapToolOutputText(t.text)} />
          </pre>
        ))
      )}
      {tc.kind === "apply_patch" && (
        <ApplyPatchBody tc={tc} onOpenPath={onOpenPath} />
      )}
      {tc.kind === "apply_command" && <ApplyCommandBody tc={tc} />}
      {!diffs.length &&
        !cmd &&
        !terminalInfo &&
        !browserResult &&
        texts.length === 0 &&
        tc.rawInput != null &&
        tc.kind !== "apply_patch" &&
        tc.kind !== "apply_command" && (
          <StructuredInputPreview rawInput={tc.rawInput} />
        )}
      {!diffs.length && !cmd && !terminalInfo && !browserResult && texts.length === 0 && tc.rawInput == null && (
        <p className="chat-card__muted">No detailed output</p>
      )}
    </div>
  );
}
