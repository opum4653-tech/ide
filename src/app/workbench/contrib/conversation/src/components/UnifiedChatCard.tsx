/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import React, { memo, useEffect, useMemo, useState } from "react";
import { useSessionStore, type ToolCallView } from "@app/ui-state/session-store";
import { usePermissionStore, selectPermissionForSession } from "@app/ui-state/permission-store";
import { piResolvePermission } from "@app/ui-contract/pi-client";
import { checkCommandRisk } from "@app/platform/security/command-risk";
import { precheckCommand } from "@app/platform/security/sandbox-guard";
import { extractInlineDiffEntries, isEditDiffToolKind } from "../controller/streamingDiff";
import { InlineDiffCard } from "./InlineDiffCard";
import type { ToolCallCluster } from "@/lib/ui/timelineUtils";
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
  formatToolCardPresentation,
  formatToolGroupPresentation,
  isTerminalToolKind,
  normalizeTerminalInvocation,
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

function shortFolderLabel(dir: string): string {
  const parts = dir.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : dir;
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
      await piResolvePermission(requestId, { optionId: opt?.optionId ?? optionKind, cancelled });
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
        <InlineDiffCard
          tc={tc}
          onOpenTool={onOpen}
          onToast={onToast}
          headerActions={headerApprovalNode}
        />
      </div>
    );
  }

  return (
    <UnifiedChatCard
      kind={isTerminal ? "terminal" : "tool"}
      icon={resolveCardIcon(presentation)}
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
      ) : (
        <ToolCallDetailBody
          tc={tc}
          onOpenPath={(p) =>
            window.dispatchEvent(new CustomEvent("app:open-file", { detail: { path: p } }))
          }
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
