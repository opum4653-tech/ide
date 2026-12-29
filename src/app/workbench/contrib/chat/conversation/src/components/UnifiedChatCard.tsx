/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { LRUCache } from "lru-cache";
import { useSessionStore, type ToolCallView } from "@app/state/sessionStore";
import { usePermissionStore, selectPermissionForSession } from "@app/state/permissionStore";
import { ninsorAgentResolvePermission } from "@app/contract/ninsorAgentClient";
import { checkCommandRisk } from "@app/platform/security/commandRisk";
import { precheckCommand } from "@app/platform/security/sandboxGuard";
import { extractInlineDiffEntries, isEditDiffToolKind } from "../controller/streamingDiff";
import { InlineDiffCard } from "./InlineDiffCard";
import { isMemoryRecallToolName } from "@app/agentRpc/stream/agentPhase";
import { ReadingIndicator, Spinner } from "@app/primitives";
import { LoadingRow } from "./LoadingRow";
import { useThemeSnapshot } from "@app/theme/client";
import type { ActivityGroupCluster } from "@/lib/ui/timelineUtils";
import { ConversationMarkdown } from "./conversationSlots";
import {
  Check,
  Copy,
  FileText,
  GitBranch,
  Layers,
  Maximize2,
  Pencil,
  ScanSearch,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import { FileIcon } from "@/lib/files/fileIcons";
import {
  classifyToolCategory,
  formatActivityGroupPresentation,
  formatCompactElapsed,
  formatToolCardPresentation,
  formatToolGroupPresentation,
  isTerminalToolKind,
  normalizeTerminalInvocation,
  type ActivityGroupTiming,
  type ToolCardCategory,
} from "../controller/toolInvocation";
import {
  UnifiedChatCard,
  ThoughtCard,
  formatMillisShort,
  formatToolDuration,
  toolElapsedMs,
  type UnifiedChatCardProps,
} from "./UnifiedChatCardShell";
import {
  InlineHeaderApproval,
  OUTPUT_COLLAPSE_LINE_LIMIT,
  TerminalToolCardBody,
} from "./UnifiedChatCardTerminal";
import { ToolCallDetailBody, extractErrorMessage } from "./UnifiedChatCardToolView";
import { SubagentToolBody } from "./SubagentToolBody";
import { isSubagentRunToolKind } from "../controller/tool/subagent";

export {
  UnifiedChatCard,
  ThoughtCard,
  formatToolDuration,
  toolElapsedMs,
  ToolCallDetailBody,
  extractErrorMessage,
  type UnifiedChatCardProps,
};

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

const OFFICIAL_CODICON_MAP: Record<string, string> = {
  agent: "codicon-hubot",
  "terminal-bash": "codicon-terminal-bash",
  "terminal-powershell": "codicon-terminal-powershell",
  terminal: "codicon-terminal",
  git: "codicon-git-branch",
  globe: "codicon-globe",
  memory: "codicon-database",
  question: "codicon-question",
  checklist: "codicon-checklist",
  notebook: "codicon-notebook",
  beaker: "codicon-beaker",
  tools: "codicon-tools",
  symbol: "codicon-symbol-structure",
  debug: "codicon-debug-alt",
  browser: "codicon-browser",
  plug: "codicon-plug",
  ide: "codicon-window",
  image: "codicon-file-media",
  diff: "codicon-diff",
  folder: "codicon-folder",
};

function resolveCardIcon(
  presentation: ReturnType<typeof formatToolCardPresentation>,
): React.ReactNode {
  if (
    presentation.targetPath &&
    (presentation.category === "read" ||
      presentation.category === "edit" ||
      presentation.category === "analyze") &&
    presentation.officialIconKey !== "folder" &&
    presentation.officialIconKey !== "diff"
  ) {
    const fileName = presentation.targetPath.split(/[\\/]/).pop() || presentation.targetPath;
    return <FileIcon fileName={fileName} className="chat-card__file-icon" />;
  }
  const codicon = presentation.officialIconKey
    ? OFFICIAL_CODICON_MAP[presentation.officialIconKey]
    : undefined;
  if (codicon) {
    return <span className={`codicon ${codicon}`} aria-hidden="true" />;
  }
  return categoryIcon(presentation.category);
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

  const handleInlinePermission = async (
    cancelled: boolean,
    optionKind: "allow" | "allow_session" | "allow_always" | "deny",
  ) => {
    if (!pendingPermission || approvalBusy) return;
    setApprovalBusy(true);
    const { requestId, sessionId: reqSid, options } = pendingPermission;
    try {
      const opt =
        options.find((o) => (o.kind as string) === optionKind || o.optionId === optionKind) ??
        options.find((o) => (cancelled ? o.kind === "deny" : o.kind.startsWith("allow")));
      await ninsorAgentResolvePermission(requestId, { optionId: opt?.optionId ?? optionKind, cancelled });
      dismissPermission(requestId, reqSid);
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
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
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

  const allowAlways = Boolean(pendingPermission?.options.some((o) => o.kind === "allow_always"));
  const commandHint = termInfo?.commandLine || termInfo?.presentedCommand || presentation.target;
  const headerApprovalNode =
    pendingMatchesCard && pendingPermission ? (
      <InlineHeaderApproval
        allowAlways={allowAlways}
        busy={approvalBusy}
        commandHint={commandHint}
        onResolve={handleInlinePermission}
      />
    ) : null;

  const actionButtons = (
    <>
      {headerApprovalNode}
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
      {(isTerminal || onOpen) && (
        <button
          type="button"
          className="chat-card__action-btn"
          onClick={(e) => {
            e.stopPropagation();
            if (isTerminal) {
              window.dispatchEvent(
                new CustomEvent("app:open-terminal", {
                  detail: {
                    ptySessionId: termInfo?.ptySessionId,
                    command: termInfo?.commandLine || termInfo?.presentedCommand || undefined,
                    cwd: termInfo?.cdDirectory,
                    output: termInfo?.outputText,
                    exitCode: termInfo?.exitCode,
                    language: termInfo?.language,
                    title: termInfo?.presentedCommand || tc.title || "Terminal",
                  },
                }),
              );
              return;
            }
            onOpen?.(tc);
          }}
          title={isTerminal ? "Open in bottom terminal" : "Open in detail panel"}
          aria-label={isTerminal ? "Open in bottom terminal" : "Open tool output in detail panel"}
        >
          <Maximize2 size={12} strokeWidth={1.75} />
        </button>
      )}
    </>
  );

  const inlineDiffEntries = useMemo(() => {
    if (tc.status === "failed") return [];
    if (!isEditDiffToolKind(tc.kind) && !tc.content.some((c) => c.type === "diff")) {
      return [];
    }
    return extractInlineDiffEntries(tc);
  }, [tc]);

  if (inlineDiffEntries.length > 0) {
    return (
      <div className="chat-card-diff-wrap" data-testid="toolcall-inline-diff">
        <InlineDiffCard
          tc={tc}
          onOpenTool={onOpen}
          onToast={onToast}
          headerActions={headerApprovalNode}
        />
      </div>
    );
  }

  const dispatchOpenTargetFile = presentation.targetPath
    ? (path = presentation.targetPath!) =>
        window.dispatchEvent(
          new CustomEvent("app:open-file", {
            detail: {
              path,
              ...(path === presentation.targetPath && presentation.startLine !== undefined
                ? { line: presentation.startLine }
                : {}),
              ...(path === presentation.targetPath && presentation.endLine !== undefined
                ? { endLine: presentation.endLine }
                : {}),
            },
          }),
        )
    : undefined;

  return (
    <UnifiedChatCard
      kind={isTerminal ? "terminal" : "tool"}
      icon={resolveCardIcon(presentation)}
      verb={presentation.verb}
      target={presentation.target}
      fileLink={
        !presentation.isFailed && presentation.targetPath && dispatchOpenTargetFile
          ? {
              name: presentation.displayFileName || presentation.targetPath,
              rangeSuffix: presentation.lineRangeSuffix,
              fullTarget: presentation.target || presentation.targetPath,
              onClick: () => dispatchOpenTargetFile(presentation.targetPath!),
            }
          : undefined
      }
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
        <TerminalToolCardBody
          termInfo={termInfo}
          risk={risk}
          sandbox={sandbox}
          visibleOutputText={visibleOutputText}
          isLongOutput={isLongOutput}
          fullOutput={fullOutput}
          totalLines={outputLines.length}
          onToggleFullOutput={() => setFullOutput((v) => !v)}
        />
      ) : isSubagentRunToolKind(tc.kind) ? (
        <SubagentToolBody tc={tc} />
      ) : (
        <ToolCallDetailBody
          tc={tc}
          onOpenPath={(p) => {
            if (dispatchOpenTargetFile) {
              dispatchOpenTargetFile(p);
            } else {
              window.dispatchEvent(new CustomEvent("app:open-file", { detail: { path: p } }));
            }
          }}
        />
      )}
    </UnifiedChatCard>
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

const MAX_GROUP_EXPANSION_ENTRIES = 500;
const groupExpansionMemory = new LRUCache<string, boolean>({ max: MAX_GROUP_EXPANSION_ENTRIES });

function readRememberedGroupExpanded(key: string | undefined, fallback: boolean): boolean {
  if (!key) return fallback;
  return groupExpansionMemory.get(key) ?? fallback;
}

function writeRememberedGroupExpanded(key: string | undefined, expanded: boolean): void {
  if (!key) return;
  groupExpansionMemory.set(key, expanded);
}

export type ToolGroupSummaryProps = {
  cluster: ActivityGroupCluster | (Omit<ActivityGroupCluster, "groupKey" | "parts"> & { groupKey?: string; parts?: ActivityGroupCluster["parts"] });
  onOpenTool?: (tc: ToolCallView) => void;
  defaultExpanded?: boolean;
  persistenceKey?: string;
  isLive?: boolean;
  isStreaming?: boolean;
  complete?: boolean;
  activeFocus?: string;
  turnTiming?: ActivityGroupTiming;
  theme?: "light" | "dark";
  markdownConfig?: unknown;
};

export function ToolGroupCard({
  cluster,
  onOpenTool,
  defaultExpanded = false,
  persistenceKey,
  isLive = false,
  isStreaming = false,
  complete = true,
  activeFocus,
  turnTiming,
  theme,
  markdownConfig,
}: ToolGroupSummaryProps) {
  const currentTheme = useThemeSnapshot((s) => s.current());
  const resolvedTheme = (theme ?? currentTheme) as "light" | "dark";
  const [expanded, setExpanded] = useState(() => readRememberedGroupExpanded(persistenceKey, defaultExpanded));
  useEffect(() => {
    if (!persistenceKey) return;
    const saved = groupExpansionMemory.get(persistenceKey);
    if (saved !== undefined && saved !== expanded) {
      setExpanded(saved);
    }
  }, [persistenceKey]);

  const handleToggle = () => {
    setExpanded((prev) => {
      const next = !prev;
      writeRememberedGroupExpanded(persistenceKey, next);
      return next;
    });
  };

  const livePhase = useSessionStore((s) => s.phase);
  const hasRunningChildTool = cluster.toolCalls.some((tc) => tc.status === "in_progress");
  const isRetryingPhase = isLive && livePhase.kind === "retrying";
  const hasRunningTool = isLive || hasRunningChildTool;
  const liveFallbackStartRef = useRef<number | undefined>(undefined);
  if (hasRunningTool && liveFallbackStartRef.current === undefined && turnTiming?.startedAt === undefined) {
    liveFallbackStartRef.current = Date.now();
  }
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!hasRunningTool) return;
    setNowTick(Date.now());
    const handle = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(handle);
  }, [hasRunningTool]);

  const effectiveTiming: ActivityGroupTiming | undefined =
    turnTiming?.startedAt !== undefined || turnTiming?.completedAt !== undefined
      ? turnTiming
      : liveFallbackStartRef.current !== undefined
        ? { startedAt: liveFallbackStartRef.current }
        : undefined;

  const summary = useMemo(
    () =>
      formatActivityGroupPresentation(
        cluster.toolCalls,
        isLive,
        cluster.parts,
        nowTick,
        activeFocus,
        effectiveTiming,
        isLive ? livePhase : undefined,
      ),
    [cluster.toolCalls, cluster.parts, isLive, nowTick, activeFocus, effectiveTiming, livePhase],
  );

  const nestedParts = useMemo(
    () =>
      cluster.parts && cluster.parts.length > 0
        ? cluster.parts
        : cluster.toolCalls.map((tc) => ({ kind: "tool_call" as const, toolCall: tc })),
    [cluster.parts, cluster.toolCalls],
  );

  const lastNestedPart = nestedParts.length > 0 ? nestedParts[nestedParts.length - 1] : undefined;
  const hasTrailingStreamingThought =
    isStreaming &&
    isLive &&
    lastNestedPart?.kind === "thought" &&
    !(lastNestedPart as { complete?: boolean }).complete;

  const elapsedLabel = formatCompactElapsed(summary.elapsedMs);
  const trailingLabel = summary.showProgressRatio
    ? (elapsedLabel ? `${summary.finished}/${summary.total} · ${elapsedLabel}` : `${summary.finished}/${summary.total}`)
    : (elapsedLabel || undefined);
  const fullAriaLabel = [
    `${summary.verb}${summary.target ? ` ${summary.target}` : ""}`,
    summary.detailSummary,
    summary.showProgressRatio ? `${summary.finished}/${summary.total}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  let activeGroupIcon: React.ReactNode = null;
  if (summary.isActive && !isRetryingPhase) {
    let runningChild: ToolCallView | undefined;
    for (let i = cluster.toolCalls.length - 1; i >= 0; i--) {
      if (cluster.toolCalls[i]?.status === "in_progress") {
        runningChild = cluster.toolCalls[i];
        break;
      }
    }
    const runningCategory = runningChild ? classifyToolCategory(runningChild.kind) : undefined;
    const isMemoryRecall =
      runningChild !== undefined &&
      (isMemoryRecallToolName(runningChild.title) || isMemoryRecallToolName(runningChild.kind));
    if (isMemoryRecall) {
      activeGroupIcon = <ReadingIndicator size={14} label={summary.verb} />;
    } else if (runningCategory === "terminal" || runningCategory === "edit") {
      activeGroupIcon = categoryIcon(runningCategory);
    } else if (
      summary.isExplore ||
      summary.isAnalyze ||
      !runningChild ||
      livePhase?.kind === "thinking" ||
      livePhase?.kind === "waiting_model" ||
      hasTrailingStreamingThought
    ) {
      activeGroupIcon = <Spinner size={12} label={summary.verb} />;
    }
  }

  return (
    <UnifiedChatCard
      kind="group"
      icon={activeGroupIcon}
      verb={summary.verb}
      target={summary.target}
      trailingMeta={trailingLabel}
      active={summary.isActive}
      failed={!summary.isActive && summary.failedCount > 0}
      expanded={expanded}
      onToggle={handleToggle}
      testId="tool-group-summary"
      dataAttributes={{
        "data-tool-count": summary.total,
        "data-tool-ids": cluster.toolCallIds.join(","),
        "data-group-live": isLive ? "true" : "false",
      }}
      ariaLabel={fullAriaLabel}
    >
      <div className="chat-card__nested-list">
        {nestedParts.map((part, idx) => {
          if (part.kind === "thought") {
            if (!part.text.trim()) return null;
            const thoughtDone = complete || Boolean(part.complete) || idx < nestedParts.length - 1;
            const thoughtStreaming = isStreaming && isLive && !thoughtDone;
            return (
              <div
                key={`thought-${idx}`}
                className="chat-card__nested-thought"
                data-testid="group-nested-thought"
                data-thinking-streaming={thoughtStreaming ? "true" : "false"}
              >
                <div className="chat-card__nested-thought-header">
                  {thoughtStreaming && (
                    <span className="chat-card__icon" aria-hidden="true">
                      <Spinner size={12} label="Thinking" />
                    </span>
                  )}
                  <span className={`chat-card__verb${thoughtStreaming ? " ob-shining-text" : ""}`}>
                    {thoughtStreaming ? "Thinking" : "Thought"}
                  </span>
                </div>
                <div className="chat-card__prose">
                  <ConversationMarkdown
                    text={part.text}
                    streaming={thoughtStreaming}
                    complete={thoughtDone}
                    markdownTheme="reasoning"
                    theme={resolvedTheme}
                    config={markdownConfig as never}
                  />
                </div>
              </div>
            );
          }
          const tc = part.toolCall;
          return (
            <ToolCallCard
              key={tc.toolCallId}
              tc={tc}
              expandMode="compact"
              nested
              onOpen={onOpenTool ? () => onOpenTool(tc) : undefined}
            />
          );
        })}
        {isLive && (isRetryingPhase || (!hasRunningChildTool && !hasTrailingStreamingThought)) && (
          <LoadingRow inline focusLabel={activeFocus} startedAt={effectiveTiming?.startedAt} />
        )}
      </div>
    </UnifiedChatCard>
  );
}
