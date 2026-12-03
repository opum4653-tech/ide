/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import React, { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { useThemeSnapshot } from "@ninide/ui-theme/client";
import { useSessionStore, type ToolCallView } from "@ninide/ui-state/session-store";
import { usePermissionStore, selectPermissionForSession } from "@ninide/ui-state/permission-store";
import { piResolvePermission } from "@ninide/ui-contract/pi-client";
import type { DiffContent, CommandOutputContent } from "@ninide/shared-types";
import { checkCommandRisk, riskLabel } from "@ninide/platform/security/command-risk";
import { precheckCommand } from "@ninide/platform/security/sandbox-guard";
import {
  computeUnifiedDiff,
  hunksToUnifiedLines,
  parsePatchToDiffLines,
  summarizeDiff,
  type DiffLine,
} from "@ninide/platform/files/unified-diff";
import { extractInlineDiffEntries, isEditDiffToolKind } from "../controller/streamingDiff";
import { InlineDiffCard } from "./InlineDiffCard";
import type { ToolCallCluster } from "@/lib/ui/timelineUtils";
import { formatDurationMs } from "@/lib/ui/duration";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  FileText,
  Folder,
  GitBranch,
  Layers,
  Maximize2,
  Pencil,
  ScanSearch,
  Search,
  Shield,
  Terminal,
  Wrench,
} from "lucide-react";
import {
  formatToolCardPresentation,
  formatToolGroupPresentation,
  isTerminalToolKind,
  normalizeTerminalInvocation,
  unwrapToolOutputText,
  type ToolCardCategory,
} from "../controller/toolInvocation";
import { AnsiText } from "./AnsiText";
import { ConversationMarkdown } from "./conversationSlots";
import type { MessagePartRenderProps } from "../parts/registryDefaults";

const OUTPUT_COLLAPSE_LINE_LIMIT = 14;

export interface UnifiedChatCardProps {
  kind: "thinking" | "terminal" | "tool" | "group";
  icon: ReactNode;
  verb: string;
  target?: string;
  secondaryMeta?: string;
  trailingMeta?: string;
  exitCode?: number;
  active?: boolean;
  failed?: boolean;
  expanded: boolean;
  collapsible?: boolean;
  nested?: boolean;
  onToggle?: () => void;
  actions?: ReactNode;
  testId?: string;
  dataAttributes?: Record<string, string | number | boolean | undefined>;
  ariaLabel?: string;
  children?: ReactNode;
}

/**
 * Single borderless Copilot Chat card shell used uniformly across all chat-panel cards
 * (thinking, terminal commands, file reads/searches/edits, and tool groups).
 */
export function UnifiedChatCard({
  kind,
  icon,
  verb,
  target,
  secondaryMeta,
  trailingMeta,
  exitCode,
  active = false,
  failed = false,
  expanded,
  collapsible = true,
  nested = false,
  onToggle,
  actions,
  testId,
  dataAttributes,
  ariaLabel,
  children,
}: UnifiedChatCardProps) {
  const rootCls = [
    "chat-card",
    `chat-card--${kind}`,
    active ? "chat-card--active" : failed ? "chat-card--failed" : "chat-card--done",
    expanded ? "chat-card--open" : "",
    nested ? "chat-card--nested" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const labelCls = active ? "chat-card__verb ob-shining-text" : "chat-card__verb";

  return (
    <section
      className={rootCls}
      data-testid={testId}
      {...dataAttributes}
    >
      <div className="chat-card__header">
        <button
          type="button"
          className="chat-card__toggle"
          onClick={collapsible ? onToggle : undefined}
          disabled={!collapsible}
          aria-expanded={collapsible ? expanded : undefined}
          aria-label={ariaLabel ?? (target ? `${verb} ${target}` : verb)}
        >
          {collapsible && (
            <ChevronRight
              size={13}
              strokeWidth={1.85}
              className="chat-card__chevron"
              aria-hidden="true"
            />
          )}
          {icon && (
            <span className="chat-card__icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className={labelCls}>{verb}</span>
          {target && (
            <span className="chat-card__target" title={target}>
              {target}
            </span>
          )}
          {secondaryMeta && (
            <span className="chat-card__chip" title={secondaryMeta}>
              <Folder size={11} strokeWidth={1.75} aria-hidden="true" />
              <span>{secondaryMeta}</span>
            </span>
          )}
        </button>

        <div className="chat-card__meta">
          {trailingMeta && <span className="chat-card__duration">{trailingMeta}</span>}
          {typeof exitCode === "number" && (
            <span
              className={
                "chat-card__exit " +
                (exitCode === 0 ? "chat-card__exit--ok" : "chat-card__exit--err")
              }
            >
              exit {exitCode}
            </span>
          )}
          {actions}
        </div>
      </div>

      {expanded && children != null && (
        <div className="chat-card__body">
          {children}
        </div>
      )}
    </section>
  );
}

export function ThoughtCard(props: MessagePartRenderProps) {
  const currentTheme = useThemeSnapshot((s) => s.current());
  const [tickMs, setTickMs] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);

  const isThought = props.part.kind === "thought";
  const thoughtDone =
    props.complete ||
    (props.part.kind === "thought" && Boolean(props.part.complete)) ||
    props.isLastPart === false;
  const streaming = isThought && props.isStreaming && !thoughtDone;

  useEffect(() => {
    if (!streaming) return;
    const start = Date.now();
    setTickMs(0);
    const handle = window.setInterval(() => setTickMs(Date.now() - start), 500);
    return () => window.clearInterval(handle);
  }, [streaming]);

  if (!isThought) return null;

  const resolvedTheme = (props.theme ?? currentTheme) as "light" | "dark";
  const elapsedText =
    tickMs === null || tickMs < 1000
      ? undefined
      : formatDurationMs(tickMs);

  const thoughtText = props.part.kind === "thought" ? props.part.text : "";

  return (
    <UnifiedChatCard
      kind="thinking"
      icon={null}
      verb={streaming ? "Thinking" : elapsedText ? `Thought for ${elapsedText}` : "Reasoning"}
      trailingMeta={streaming ? elapsedText : undefined}
      active={streaming}
      expanded={expanded}
      onToggle={() => setExpanded((v) => !v)}
      dataAttributes={{
        "data-thinking-streaming": streaming ? "true" : "false",
        "data-thinking-complete": props.complete ? "true" : "false",
      }}
    >
      <div className="chat-card__prose">
        <ConversationMarkdown
          text={thoughtText}
          streaming={props.isStreaming}
          complete={props.complete}
          markdownTheme="reasoning"
          theme={resolvedTheme}
          config={props.markdownConfig as never}
        />
      </div>
    </UnifiedChatCard>
  );
}

function categoryIcon(category: ToolCardCategory) {
  switch (category) {
    case "terminal":
      return <Terminal size={13} strokeWidth={1.85} />;
    case "read":
      return <FileText size={13} strokeWidth={1.85} />;
    case "search":
      return <Search size={13} strokeWidth={1.85} />;
    case "analyze":
      return <ScanSearch size={13} strokeWidth={1.85} />;
    case "edit":
      return <Pencil size={13} strokeWidth={1.85} />;
    case "task":
      return <GitBranch size={13} strokeWidth={1.85} />;
    default:
      return <Wrench size={13} strokeWidth={1.85} />;
  }
}

function shortFolderLabel(dir: string): string {
  const parts = dir.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : dir;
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
  return elapsed === null ? null : formatMillisShort(elapsed);
}

function formatMillisShort(ms: number): string {
  if (ms < 1_000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1_000);
  return `${minutes}m ${seconds}s`;
}

export type ToolCallCardProps = {
  tc: ToolCallView;
  onOpen?: (tc: ToolCallView) => void;
  onToast?: (msg: string) => void;
  expandMode?: "auto" | "expanded" | "compact";
  nested?: boolean;
};

function ToolCallCardInner({
  tc,
  onOpen,
  onToast,
  expandMode = "auto",
  nested = false,
}: ToolCallCardProps) {
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [fullOutput, setFullOutput] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const sessionId = useSessionStore((s) => s.sessionId);
  const pendingPermission = usePermissionStore(selectPermissionForSession(sessionId));
  const dismissPermission = usePermissionStore((s) => s.dismiss);

  const presentation = useMemo(() => formatToolCardPresentation(tc, now), [tc, now]);
  const isTerminal = presentation.category === "terminal" || isTerminalToolKind(tc.kind);

  const pendingMatchesCard = useMemo(() => {
    if (!pendingPermission || tc.status !== "in_progress") return false;
    const reqToolCallId = (pendingPermission as { toolCallId?: unknown }).toolCallId;
    return typeof reqToolCallId === "string" && reqToolCallId.length > 0 && reqToolCallId === tc.toolCallId;
  }, [pendingPermission, tc.status, tc.toolCallId]);

  const handleInlinePermission = async (cancelled: boolean, optionKind: "allow" | "allow_always" | "deny") => {
    if (!pendingPermission || approvalBusy) return;
    setApprovalBusy(true);
    const { requestId, sessionId: reqSid, options } = pendingPermission;
    dismissPermission(requestId, reqSid);
    try {
      const opt =
        options.find((o) => o.kind === optionKind) ??
        options.find((o) => (cancelled ? o.kind === "deny" : o.kind.startsWith("allow")));
      await piResolvePermission(requestId, { optionId: opt?.optionId, cancelled });
    } catch (err) {
      console.error("[UnifiedChatCard] inline permission failed", err);
    } finally {
      setApprovalBusy(false);
    }
  };

  const [expanded, setExpanded] = useState(
    expandMode === "expanded" || (isTerminal && expandMode !== "compact"),
  );

  useEffect(() => {
    if (tc.status !== "in_progress") return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [tc.status]);

  const termInfo = useMemo(
    () => (isTerminal ? normalizeTerminalInvocation(tc, now) : null),
    [isTerminal, now, tc],
  );

  const risk = useMemo(
    () => (termInfo?.commandLine ? checkCommandRisk(termInfo.commandLine) : null),
    [termInfo?.commandLine],
  );
  const sandbox = useMemo(
    () => (termInfo?.commandLine ? precheckCommand(termInfo.commandLine) : null),
    [termInfo?.commandLine],
  );

  const outputLines = useMemo(() => {
    if (!termInfo?.outputText) return [];
    return termInfo.outputText.split(/\r?\n/);
  }, [termInfo?.outputText]);

  const isLongOutput = outputLines.length > OUTPUT_COLLAPSE_LINE_LIMIT;
  const visibleOutputText = useMemo(() => {
    if (!termInfo?.outputText) return "";
    if (!isLongOutput || fullOutput) return termInfo.outputText;
    return outputLines.slice(0, OUTPUT_COLLAPSE_LINE_LIMIT).join("\n");
  }, [fullOutput, isLongOutput, outputLines, termInfo?.outputText]);

  const isExpanded = expandMode === "expanded" || expanded || pendingMatchesCard;

  const durationText =
    presentation.durationMs != null ? formatMillisShort(presentation.durationMs) : undefined;

  const handleCopyCommand = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const textToCopy = termInfo?.commandLine || termInfo?.presentedCommand || presentation.target;
    if (!textToCopy || !navigator.clipboard?.writeText) return;
    void navigator.clipboard.writeText(textToCopy).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    });
  };

  const actionButtons = (
    <>
      {isTerminal && (termInfo?.commandLine || termInfo?.presentedCommand) && (
        <button
          type="button"
          className="chat-card__action-btn"
          onClick={handleCopyCommand}
          title={copied ? "Copied" : "Copy command"}
          aria-label={copied ? "Copied command" : "Copy command"}
        >
          {copied ? <Check size={12} strokeWidth={2} /> : <Copy size={12} strokeWidth={1.75} />}
        </button>
      )}
      {onOpen && (
        <button
          type="button"
          className="chat-card__action-btn"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(tc);
          }}
          title="Open in detail panel"
          aria-label="Open tool output in detail panel"
        >
          <Maximize2 size={12} strokeWidth={1.75} />
        </button>
      )}
    </>
  );

  const inlineDiffEntries = useMemo(() => {
    if (nested || tc.status === "failed") return [];
    if (!isEditDiffToolKind(tc.kind) && !tc.content.some((c) => c.type === "diff")) {
      return [];
    }
    return extractInlineDiffEntries(tc);
  }, [nested, tc]);

  if (inlineDiffEntries.length > 0) {
    return (
      <div className="chat-card-diff-wrap" data-testid="toolcall-inline-diff">
        <InlineDiffCard tc={tc} onOpenTool={onOpen} onToast={onToast} />
        {pendingMatchesCard && pendingPermission && (
          <InlineCardApproval
            title={
              (pendingPermission as { title?: string; toolName?: string }).title ||
              (pendingPermission as { toolName?: string }).toolName ||
              "Approval required"
            }
            allowAlways={pendingPermission.options.some((o) => o.kind === "allow_always")}
            busy={approvalBusy}
            commandHint={presentation.target}
            onResolve={handleInlinePermission}
          />
        )}
      </div>
    );
  }

  return (
    <UnifiedChatCard
      kind={isTerminal ? "terminal" : "tool"}
      icon={categoryIcon(presentation.category)}
      verb={presentation.verb}
      target={presentation.target}
      secondaryMeta={termInfo?.cdDirectory ? shortFolderLabel(termInfo.cdDirectory) : undefined}
      trailingMeta={durationText}
      exitCode={isTerminal && !termInfo?.isRunning ? termInfo?.exitCode : undefined}
      active={presentation.isActive}
      failed={presentation.isFailed}
      expanded={isExpanded}
      nested={nested}
      collapsible={expandMode !== "expanded"}
      onToggle={() => setExpanded((v) => !v)}
      actions={actionButtons}
      testId={isTerminal ? "terminal-tool-card" : isExpanded ? "toolcall-expanded" : "toolcall-card"}
      dataAttributes={{ "data-toolcall-id": tc.toolCallId }}
    >
      {isTerminal && termInfo ? (
        <div className="chat-card__terminal">
          {((risk && risk.level !== "low") || sandbox?.action === "deny") && (
            <div className="chat-card__risks">
              {risk && risk.level !== "low" && (
                <span
                  className={risk.level === "high" ? "cmd-risk cmd-risk--high" : "cmd-risk cmd-risk--medium"}
                  role="status"
                >
                  <AlertTriangle size={12} aria-hidden="true" /> {riskLabel(risk.level)}
                </span>
              )}
              {sandbox?.action === "deny" && (
                <span
                  className="cmd-risk cmd-risk--high"
                  role="status"
                  title={`Protected path: ${sandbox.reason} (${sandbox.target})`}
                >
                  <Shield size={12} aria-hidden="true" /> Protected path
                </span>
              )}
            </div>
          )}
          {pendingMatchesCard && pendingPermission && (
            <InlineCardApproval
              title={
                (pendingPermission as { title?: string; toolName?: string }).title ||
                (pendingPermission as { toolName?: string }).toolName ||
                "Approval required"
              }
              allowAlways={pendingPermission.options.some((o) => o.kind === "allow_always")}
              busy={approvalBusy}
              commandHint={termInfo?.commandLine || termInfo?.presentedCommand || presentation.target}
              onResolve={handleInlinePermission}
            />
          )}

          {termInfo.outputText ? (
            <div className="chat-card__output-wrap">
              <pre
                className="chat-card__output"
                data-testid="terminal-card-output"
              >
                <AnsiText text={visibleOutputText} />
              </pre>
              {isLongOutput && (
                <button
                  type="button"
                  className="chat-card__more-btn"
                  onClick={() => setFullOutput((v) => !v)}
                >
                  {fullOutput
                    ? "Show fewer lines"
                    : `Show all ${outputLines.length} lines`}
                </button>
              )}
            </div>
          ) : termInfo.isRunning ? (
            <div className="chat-card__muted">Waiting for terminal output…</div>
          ) : (
            <div className="chat-card__muted">No output</div>
          )}
        </div>
      ) : (
        <ToolCallDetailBody
          tc={tc}
          onOpenPath={(p) =>
            window.dispatchEvent(new CustomEvent("ninide:open-file", { detail: { path: p } }))
          }
        />
      )}
      {!isTerminal && pendingMatchesCard && pendingPermission && (
        <InlineCardApproval
          title={
            (pendingPermission as { title?: string; toolName?: string }).title ||
            (pendingPermission as { toolName?: string }).toolName ||
            "Approval required"
          }
          allowAlways={pendingPermission.options.some((o) => o.kind === "allow_always")}
          busy={approvalBusy}
          commandHint={presentation.target}
          onResolve={handleInlinePermission}
        />
      )}
    </UnifiedChatCard>
  );
}

function InlineCardApproval({
  title,
  allowAlways,
  busy,
  commandHint,
  onResolve,
}: {
  title: string;
  allowAlways: boolean;
  busy: boolean;
  commandHint?: string;
  onResolve: (cancelled: boolean, kind: "allow" | "allow_always" | "deny") => Promise<void>;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const compactHint = commandHint
    ? commandHint.length > 44 ? `${commandHint.slice(0, 41)}...` : commandHint
    : undefined;

  return (
    <div className="chat-card__approval" data-testid="chat-card-inline-approval">
      <div className="chat-card__approval-info">
        <span className="chat-card__approval-label">{title}</span>
        {commandHint && (
          <code className="chat-card__approval-preview" title={commandHint}>
            {commandHint}
          </code>
        )}
      </div>
      <div className="chat-card__approval-actions">
        <div className="chat-card__approval-split">
          <button
            type="button"
            className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-btn--split-main"
            disabled={busy}
            onClick={() => {
              setMenuOpen(false);
              void onResolve(false, "allow");
            }}
          >
            Allow
          </button>
          {allowAlways && (
            <button
              type="button"
              className="chat-card__approval-btn chat-card__approval-btn--allow chat-card__approval-caret"
              disabled={busy}
              aria-label="More allow options"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              <span className="codicon codicon-chevron-down" aria-hidden="true" />
            </button>
          )}
          {menuOpen && allowAlways && (
            <div className="chat-card__approval-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                className="chat-card__approval-item"
                onClick={() => {
                  setMenuOpen(false);
                  void onResolve(false, "allow");
                }}
              >
                Allow in This Session
              </button>
              <button
                type="button"
                role="menuitem"
                className="chat-card__approval-item"
                onClick={() => {
                  setMenuOpen(false);
                  void onResolve(false, "allow_always");
                }}
              >
                {compactHint ? `Always Allow "${compactHint}"` : "Always Allow in Workspace"}
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          className="chat-card__approval-btn chat-card__approval-btn--deny"
          disabled={busy}
          onClick={() => {
            setMenuOpen(false);
            void onResolve(true, "deny");
          }}
        >
          Deny
        </button>
      </div>
    </div>
  );
}

export const ToolCallCard = memo(ToolCallCardInner);

export type TerminalToolCardProps = {
  tc: ToolCallView;
  onOpen?: (tc: ToolCallView) => void;
  compact?: boolean;
};

export const TerminalToolCard = memo(function TerminalToolCardCompat({
  tc,
  onOpen,
  compact = false,
}: TerminalToolCardProps) {
  return (
    <ToolCallCard
      tc={tc}
      onOpen={onOpen}
      expandMode={compact ? "compact" : "auto"}
    />
  );
});

export type ToolGroupSummaryProps = {
  cluster: Extract<ToolCallCluster, { kind: "parallel" }>;
  onOpenTool?: (tc: ToolCallView) => void;
  defaultExpanded?: boolean;
};

export function ToolGroupCard({
  cluster,
  onOpenTool,
  defaultExpanded = false,
}: ToolGroupSummaryProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const summary = useMemo(
    () => formatToolGroupPresentation(cluster.toolCalls),
    [cluster.toolCalls],
  );

  return (
    <UnifiedChatCard
      kind="group"
      icon={
        summary.isAnalyze
          ? <ScanSearch size={13} strokeWidth={1.85} />
          : summary.isExplore
            ? <Search size={13} strokeWidth={1.85} />
            : <Layers size={13} strokeWidth={1.85} />
      }
      verb={summary.verb}
      target={summary.target}
      trailingMeta={summary.isActive ? `${summary.finished}/${summary.total}` : undefined}
      active={summary.isActive}
      expanded={expanded}
      onToggle={() => setExpanded((v) => !v)}
      testId="tool-group-summary"
      dataAttributes={{
        "data-tool-count": summary.total,
        "data-tool-ids": cluster.toolCallIds.join(","),
      }}
      ariaLabel={`${summary.verb} ${summary.target} (${summary.finished}/${summary.total})`}
    >
      <div className="chat-card__nested-list">
        {cluster.toolCalls.map((tc) => (
          <ToolCallCard
            key={tc.toolCallId}
            tc={tc}
            expandMode="compact"
            nested
            onOpen={onOpenTool ? () => onOpenTool(tc) : undefined}
          />
        ))}
      </div>
    </UnifiedChatCard>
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
  const texts = tc.content.filter((c) => c.type === "text") as Array<{
    type: "text";
    text: string;
  }>;

  return (
    <div className="tool-detail">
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
      {!terminalInfo && texts.map((t, i) => (
        <pre key={i} className="chat-card__output">
          <AnsiText text={unwrapToolOutputText(t.text)} />
        </pre>
      ))}
      {tc.kind === "apply_patch" && (
        <ApplyPatchBody tc={tc} onOpenPath={onOpenPath} />
      )}
      {tc.kind === "apply_command" && <ApplyCommandBody tc={tc} />}
      {!diffs.length && !cmd && texts.length === 0 && tc.rawInput != null && tc.kind !== "apply_patch" && tc.kind !== "apply_command" && (
        <pre className="chat-card__output">
          {typeof tc.rawInput === "string"
            ? tc.rawInput
            : JSON.stringify(tc.rawInput, null, 2)}
        </pre>
      )}
      {!diffs.length && !cmd && texts.length === 0 && tc.rawInput == null && (
        <p className="chat-card__muted">No detailed output</p>
      )}
    </div>
  );
}

export function extractErrorMessage(tc: ToolCallView): string {
  const texts = tc.content.filter((c) => c.type === "text") as Array<{ type: "text"; text: string }>;
  for (const t of texts) {
    const txt = t.text.trim();
    if (!txt) continue;
    const m = txt.match(/^(?:Error|apply_patch failed|apply_command failed|apply_patch: |TypeError|RangeError|SyntaxError)[:\uff1a]\s*(.+)$/m);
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
        <span className="tool-detail__streaming-label ob-shining-text">Live output</span>
      </div>
      <pre className="chat-card__output"><AnsiText text={preview} /></pre>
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
  if (diff.patch && diff.patch.trim()) {
    lines = parsePatchToDiffLines(diff.patch);
  } else if (diff.hunks && diff.hunks.length && !oldText && !newText) {
    lines = hunksToUnifiedLines(diff.hunks);
  } else {
    lines = computeUnifiedDiff(oldText, newText, 3);
  }

  const computed = summarizeDiff(lines);
  const summary = {
    added: typeof diff.added === "number" ? diff.added : computed.added,
    removed: typeof diff.removed === "number" ? diff.removed : computed.removed,
  };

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
              {l.kind === "hunk" ? "···" : l.kind === "del" ? (l.oldLine ?? "") : (l.newLine ?? l.oldLine ?? "")}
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
