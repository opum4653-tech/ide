/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import React, { memo, useEffect, useState } from "react";
import { useLocale } from "@ninide/ui-locale/client";
import type { ToolCallView } from "@ninide/ui-state/session-store";
import type { DiffContent, CommandOutputContent } from "@ninide/shared-types";
import { checkCommandRisk, riskLabel } from "@ninide/platform/security/command-risk";
import { precheckCommand } from "@ninide/platform/security/sandbox-guard";
import { computeUnifiedDiff, hunksToUnifiedLines, summarizeDiff, type DiffLine } from "@ninide/platform/files/unified-diff";
import { CheckIcon } from "@ninide/ui-primitives/icons";
import { AlertTriangle, Shield } from "lucide-react";
import {
  detectToolRenderer,
  rendererLabel,
  summarizeTool,
} from "@/lib/markdown/toolRenderers";
import { AnsiText } from "./AnsiText";

type ToolCallCardProps = {
  tc: ToolCallView;
   
  onOpen?: (tc: ToolCallView) => void;

  expandMode?: "auto" | "expanded" | "compact";
};

function ToolCallCardInner({ tc, onOpen, expandMode = "auto" }: ToolCallCardProps) {

  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (tc.status !== "in_progress") return;
    const handle = window.setInterval(() => setTick((n) => n + 1), 1_000);
    return () => window.clearInterval(handle);
  }, [tc.status]);
  void tick;

  const statusCls =
    tc.status === "completed"
      ? "toolcall--ok"
      : tc.status === "failed"
        ? "toolcall--err"
        : "toolcall--run";

  const statusLabel =
    tc.status === "completed" ? "Complete" : tc.status === "failed" ? "Failed" : "Running";

  const statusMark = (
    <span
      className={
        "toolcall__status-mark toolcall__status-mark--" + tc.status
      }
      aria-hidden="true"
    >
      {tc.status === "completed" ? (
        <CheckIcon size={10} strokeWidth={3} />
      ) : tc.status === "failed" ? (
        "!"
      ) : (
        "…"
      )}
    </span>
  );

  const locale = useLocale();
   
  const [expanded, setExpanded] = useState(expandMode === "expanded");
  const isExpanded = expandMode === "expanded" || (expandMode === "auto" && expanded);
  const canToggleInline = expandMode === "auto";

  const onCardClick = (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
    if (canToggleInline && (e.altKey || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      setExpanded((v) => !v);
      return;
    }

    if ("shiftKey" in e && e.shiftKey) {
      e.preventDefault();
      onOpen?.(tc);
      return;
    }
    onOpen?.(tc);
  };
  const onDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (!canToggleInline) return;
    e.preventDefault();
    setExpanded((v) => !v);
  };

  const shortTitle = shortenTitle(tc.title, tc.kind);

  const elapsedMs = toolElapsedMs(tc, Date.now());
  const durationLabel = elapsedMs === null ? null : formatMillisAsHumanShort(elapsedMs);

  const renderer = detectToolRenderer(tc.kind);
  const specialized =
    renderer !== "default" && renderer !== "unknown";
  const kindLabel = specialized
    ? rendererLabel(renderer)
    : prettyKind(tc.kind);
  const summary = specialized ? summarizeTool(tc, renderer) : shortTitle;

  if (isExpanded) {
    return (
      <div className="toolcall toolcall--expanded" data-testid="toolcall-expanded" data-toolcall-id={tc.toolCallId} tabIndex={-1}>
        <div className="toolcall__header">
          <span className="toolcall__kind">{kindLabel}</span>
          <span className="toolcall__title">{summary}</span>
          <span className={"toolcall__status " + statusCls}>{statusMark} {statusLabel}</span>
          {durationLabel && <span className="toolcall__duration">{durationLabel}</span>}
          {canToggleInline && (
            <button
              type="button"
              className="toolcall__expand-toggle"
              onClick={(e) => { e.stopPropagation(); setExpanded(false); }}
              aria-label="Collapse"
              data-testid="toolcall-collapse"
            >
              ▴ Collapse
            </button>
          )}
        </div>
        <ToolCallDetailBody tc={tc} onOpenPath={() => {}} />
      </div>
    );
  }
  return (
    <div
      className={"toolcall toolcall--compact " + statusCls}
      role="button"
      tabIndex={0}
      onClick={onCardClick}
      onDoubleClick={onDoubleClick}
      onKeyDown={(e) => {

        if (e.key === "Enter" && e.shiftKey) {
          e.preventDefault();
          onOpen?.(tc);
          return;
        }
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (canToggleInline) {
            setExpanded((v) => !v);
          } else {
            onOpen?.(tc);
          }
          return;
        }
      }}
      title={`${tc.kind}: ${tc.title}（${statusLabel}${durationLabel ? " · " + durationLabel : ""}，${locale.t("chat.tool.detailHint")}）`}
      aria-label={`${tc.kind} ${summary} ${statusLabel}${durationLabel ? " " + durationLabel : ""}`}
    >
      {statusMark}
      <span className="toolcall__kind">{kindLabel}</span>
      <span className="toolcall__title">{summary}</span>
      {durationLabel && (
          <span
            className="toolcall__duration"
            data-testid="toolcall-duration"
            data-duration-ms={elapsedMs ?? 0}
          >
            {durationLabel}
          </span>
        )}
      {canToggleInline && (
        <button
          type="button"
          className="toolcall__expand-toggle"
          onClick={(e) => { e.stopPropagation(); setExpanded(true); }}
          title={locale.t("chat.tool.expand")}
          aria-label={locale.t("chat.tool.expand")}
          data-testid="toolcall-expand"
        >
          ▾
        </button>
      )}
    </div>
  );
}

export function toolElapsedMs(
  tc: Pick<ToolCallView, "startedAt" | "completedAt" | "status">,
  now: number,
): number | null {
  if (typeof tc.startedAt !== "number") return null;
  const end = typeof tc.completedAt === "number" ? tc.completedAt : now;
  return Math.max(0, end - tc.startedAt);
}

export function formatToolDuration(
  startedAt: number | undefined,
  status: ToolCallView["status"],
  now: number,
  completedAt?: number,
): string | null {
  const elapsed = toolElapsedMs({ startedAt, completedAt, status }, now);
  return elapsed === null ? null : formatMillisAsHumanShort(elapsed);
}

function formatMillisAsHumanShort(ms: number): string {
  if (ms < 1_000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1_000);
  return `${minutes}m ${seconds}s`;
}

export const ToolCallCard = memo(ToolCallCardInner);

function prettyKind(kind: string): string {
  const k = (kind || "tool").toLowerCase();
  if (k.includes("edit") || k === "write" || k === "write_file") return "edit";
  if (k.includes("read")) return "read";
  if (k.includes("shell") || k.includes("terminal") || k.includes("execute") || k === "bash")
    return "shell";
  if (k.includes("search") || k.includes("grep") || k.includes("glob")) return "search";
  if (k.includes("list")) return "list";
  if (k.includes("ask") || k.includes("question") || k === "other") return "ask";
  return k.length > 12 ? k.slice(0, 12) : k;
}

function shortenTitle(title: string, kind: string): string {
  const t = (title || "").trim();
  if (!t) return kind || "tool";
   
  const write = t.match(/Write\s+[`'"]?(.+?)[`'"]?\s*$/i);
  if (write?.[1]) return write[1];
   
  const exec = t.match(/^(?:Execute|Run)\s+[`'"]?(.+?)[`'"]?\s*$/i);
  if (exec?.[1]) {
    const cmd = exec[1];
    return cmd.length > 64 ? cmd.slice(0, 64) + "…" : cmd;
  }
  return t.length > 72 ? t.slice(0, 72) + "…" : t;
}

export function ToolCallDetailBody({
  tc,
  onOpenPath,
}: {
  tc: ToolCallView;
  onOpenPath?: (path: string) => void;
}) {
  const diff = tc.content.find((c) => c.type === "diff") as DiffContent | undefined;
  const cmd = tc.content.find((c) => c.type === "command_output") as
    | CommandOutputContent
    | undefined;
  const texts = tc.content.filter((c) => c.type === "text") as Array<{
    type: "text";
    text: string;
  }>;

  return (
    <div className="tool-detail">
      <div className="tool-detail__meta">
        <span className="toolcall__kind">{prettyKind(tc.kind)}</span>
        <span className={"tool-detail__status tool-detail__status--" + tc.status}>
          {tc.status === "completed"
            ? "Complete"
            : tc.status === "failed"
              ? "Failed"
              : "Running"}
        </span>
      </div>
      <h3 className="tool-detail__title">{tc.title}</h3>

      {diff && (
        <DiffView
          diff={diff.diff}
          onOpenPath={onOpenPath}
        />
      )}
      {cmd && (
        <div className="toolcall__cmd">
          {cmd.command && <CommandRiskBadge command={cmd.command} />}
          {cmd.command && (
            <pre className="toolcall__cmd-line">
              <span className="toolcall__prompt">$</span>
              {cmd.command}
            </pre>
          )}
          {cmd.output && <pre className="toolcall__output"><AnsiText text={cmd.output} /></pre>}
        </div>
      )}
      {null}
      {tc.partial === true && tc.status !== "failed" && (
        <StreamingToolOutput tc={tc} />
      )}

      {null}
      {tc.status === "failed" && <FailedToolCallError tc={tc} />}

      {texts.map((t, i) => (
        <pre key={i} className="toolcall__text">
          <AnsiText text={t.text} />
        </pre>
      ))}

      {null}
      {tc.kind === "apply_patch" && (
        <ApplyPatchBody tc={tc} onOpenPath={onOpenPath} />
      )}

      {null}
      {tc.kind === "apply_command" && <ApplyCommandBody tc={tc} />}

      {!diff && !cmd && texts.length === 0 && tc.rawInput != null && tc.kind !== "apply_patch" && tc.kind !== "apply_command" && (
        <pre className="toolcall__text toolcall__raw-input">
          {typeof tc.rawInput === "string"
            ? tc.rawInput
            : JSON.stringify(tc.rawInput, null, 2)}
        </pre>
      )}
      {!diff && !cmd && texts.length === 0 && tc.rawInput == null && (
        <p className="tool-detail__empty">No detailed output</p>
      )}
    </div>
  );
}

export function extractErrorMessage(tc: ToolCallView): string {
  const texts = tc.content.filter((c) => c.type === "text") as Array<{ type: "text"; text: string }>;
  for (const t of texts) {
    const txt = t.text.trim();
    if (!txt) continue;
    const m = txt.match(/^(?:Error|apply_patch failed|apply_command failed|apply_patch: |TypeError|RangeError|SyntaxError)[:：]\s*(.+)$/m);
    if (m) return m[1].trim().split("\n")[0];
    const ec = txt.match(/exit (?:code )?(\d+)/);
    if (ec) return `Process exited with code ${ec[1]}`;
  }
  for (const t of texts) {
    const first = t.text.trim().split("\n").find((line) => line.trim());
    if (first) return first.slice(0, 240);
  }
  return "Tool call failed (no detailed error information)";
}

function StreamingToolOutput({ tc }: { tc: ToolCallView }) {
  const preview = (() => {
    const r = tc.partialResult;
    if (typeof r === "string") return r;
    try {
      return JSON.stringify(r, null, 2);
    } catch {
      return String(r);
    }
  })();
  return (
    <div className="tool-detail__streaming" aria-live="polite">
      <div className="tool-detail__streaming-head">
        <span className="tool-detail__streaming-dot" aria-hidden="true" />
        <span className="tool-detail__streaming-label">Live output</span>
      </div>
      <pre className="tool-detail__streaming-body"><AnsiText text={preview} /></pre>
    </div>
  );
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
          <span className="apply-patch-body__hunks">{
            hunks === 1 ? "1 hunk" : `${hunks} hunks`
          }</span>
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
          <span className="apply-command-body__duration">{
            duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(2)}s`
          }</span>
        )}
      </div>
    </div>
  );
}

function CommandRiskBadge({ command }: { command: string }) {
  const risk = checkCommandRisk(command);
   
  const sandboxCheck = precheckCommand(command);
  const hasRisk = risk.level !== "low";
  const hasSandboxDeny = sandboxCheck.action === "deny";

  if (!hasRisk && !hasSandboxDeny) return null;

  const badges: React.ReactNode[] = [];
  if (hasRisk) {
    const cls = risk.level === "high" ? "cmd-risk cmd-risk--high" : "cmd-risk cmd-risk--medium";
    const reasons = risk.reasons.length > 0 ? `\nReasons: ${risk.reasons.join("; ")}` : "";
    badges.push(
      <span key="risk" className={cls} role="status" title={`${riskLabel(risk.level)} command${reasons}`}>
        <AlertTriangle size={14} aria-hidden="true" /> {riskLabel(risk.level)}
      </span>,
    );
  }
  if (hasSandboxDeny) {
    badges.push(
      <span key="sandbox" className="cmd-risk cmd-risk--high" role="status"
        title={`Protected path: ${sandboxCheck.reason} (${sandboxCheck.target})`}>
        <Shield size={14} aria-hidden="true" /> Protected path
      </span>,
    );
  }
  return <>{badges}</>;
}

function DiffView({
  diff,
  onOpenPath,
}: {
  diff: DiffContent["diff"];
  onOpenPath?: (path: string) => void;
}) {
  const path = diff.path || "";
  const oldText = diff.old ?? "";
  const newText = diff.new ?? "";

  let lines: DiffLine[];
  if (diff.hunks && diff.hunks.length && !oldText && !newText) {
    lines = hunksToUnifiedLines(diff.hunks);
  } else {
    lines = computeUnifiedDiff(oldText, newText, 3);
  }

  const summary = summarizeDiff(lines);

  const pathEl = path ? (
    <button
      type="button"
      className="diff__path diff__path--clickable"
      onClick={() => onOpenPath?.(path)}
      title={`Open: ${path}`}
    >
      {path}
    </button>
  ) : (
    <div className="diff__path">(unknown path)</div>
  );

  return (
    <div className="diff">
      {pathEl}
      {lines.length > 0 && (
        <div className="diff__stats">
          <span className="diff__stats-add">+{summary.added}</span>
          <span className="diff__stats-del">-{summary.removed}</span>
        </div>
      )}
      <pre className="diff__body">
        {lines.map((l, i) => (
          <div key={i} className={`diff__line diff__line--${l.kind}`}>
            <span className="diff__line-num">
              {l.oldLine ?? ""}
              {l.newLine != null && l.oldLine != null ? "," : ""}
              {l.newLine ?? ""}
            </span>
            <span className="diff__line-prefix">
              {l.kind === "add" ? "+" : l.kind === "del" ? "-" : " "}
            </span>
            <span className="diff__line-text">{l.text}</span>
          </div>
        ))}
      </pre>
    </div>
  );
}
