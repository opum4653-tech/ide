/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState, type ReactNode } from "react";
import { Spinner } from "@app/primitives";
import { useThemeSnapshot } from "@app/theme/client";
import type { ToolCallView } from "@app/state/sessionStore";
import { formatDurationMs } from "@/lib/ui/duration";
import { ChevronRight, Folder } from "lucide-react";
import { ConversationMarkdown } from "./conversationSlots";
import type { MessagePartRenderProps } from "../parts/registryDefaults";

export interface UnifiedChatCardFileLink {
  name: string;
  rangeSuffix?: string;
  fullTarget?: string;
  onClick: () => void;
}

export interface UnifiedChatCardProps {
  kind: "thinking" | "terminal" | "tool" | "group";
  icon: ReactNode;
  verb: string;
  target?: string;
  fileLink?: UnifiedChatCardFileLink;
  secondaryMeta?: string;
  trailingMeta?: string;
  exitCode?: number | null;
  active?: boolean;
  failed?: boolean;
  expanded: boolean;
  nested?: boolean;
  collapsible?: boolean;
  onToggle?: () => void;
  actions?: ReactNode;
  testId?: string;
  dataAttributes?: Record<string, string | number | boolean | undefined>;
  ariaLabel?: string;
  children?: ReactNode;
}

export function UnifiedChatCard({
  kind,
  icon,
  verb,
  target,
  fileLink,
  secondaryMeta,
  trailingMeta,
  exitCode,
  active = false,
  failed = false,
  expanded,
  nested = false,
  collapsible = true,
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

  const isInlineSummaryGroup = kind === "group";
  const labelWrapCls = active ? "chat-card__label ob-shining-text" : "chat-card__label";
  const toggleCls = [
    isInlineSummaryGroup ? "chat-card__toggle chat-card__toggle--group" : "chat-card__toggle",
    fileLink ? "chat-card__toggle--with-file-link" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      className={rootCls}
      data-testid={testId}
      {...dataAttributes}
    >
      <div
        className={collapsible ? "chat-card__header chat-card__header--clickable" : "chat-card__header"}
        onClick={(e) => {
          if (!collapsible || !onToggle) return;
          const targetEl = e.target as HTMLElement | null;
          if (targetEl?.closest("button, a, input, select, textarea, [data-no-card-toggle='true']")) return;
          onToggle();
        }}
      >
        <button
          type="button"
          className={toggleCls}
          onClick={collapsible ? onToggle : undefined}
          disabled={!collapsible}
          aria-expanded={collapsible ? expanded : undefined}
          aria-label={ariaLabel ?? (target ? `${verb} ${target}` : verb)}
          title={ariaLabel}
        >
          {!isInlineSummaryGroup && collapsible && (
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
          <span className={labelWrapCls}>
            <span className="chat-card__verb">{verb}</span>
            {!fileLink && target && (
              <span className="chat-card__target" title={target}>
                {isInlineSummaryGroup ? ` ${target}` : target}
              </span>
            )}
          </span>
          {!fileLink && secondaryMeta && (
            <span className="chat-card__chip" title={secondaryMeta}>
              {kind !== "group" && <Folder size={11} strokeWidth={1.75} aria-hidden="true" />}
              <span>{secondaryMeta}</span>
            </span>
          )}
          {isInlineSummaryGroup && trailingMeta && (
            <span className="chat-card__duration chat-card__duration--inline">{trailingMeta}</span>
          )}
          {isInlineSummaryGroup && collapsible && (
            <ChevronRight
              size={13}
              strokeWidth={1.85}
              className="chat-card__chevron"
              aria-hidden="true"
            />
          )}
        </button>

        {fileLink && (
          <button
            type="button"
            className="chat-card__file-link"
            data-testid="chat-card-file-link"
            title={fileLink.fullTarget || fileLink.name}
            aria-label={`Open ${fileLink.fullTarget || fileLink.name} in editor`}
            onClick={(e) => {
              e.stopPropagation();
              fileLink.onClick();
            }}
          >
            <span className="chat-card__file-name">{fileLink.name}</span>
            {fileLink.rangeSuffix && (
              <span className="chat-card__line-range">{fileLink.rangeSuffix}</span>
            )}
          </button>
        )}

        {(!isInlineSummaryGroup || typeof exitCode === "number" || actions != null) && (
          <div className="chat-card__meta">
            {!isInlineSummaryGroup && trailingMeta && (
              <span className="chat-card__duration">{trailingMeta}</span>
            )}
            {!isInlineSummaryGroup && active && (
              <span
                className="chat-card__status-spinner"
                data-testid="chat-card-running-spinner"
                aria-label="Running"
                title="Running"
              >
                <Spinner size={12} label="Running" />
              </span>
            )}
            {typeof exitCode === "number" && !active && (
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
        )}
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
  const thoughtHeadline = thoughtText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[#>*\-\s`]+/, "").replace(/[`*_]+/g, "").trim())
    .find(Boolean) ?? "";
  const shortThoughtHeadline =
    thoughtHeadline.length > 48 ? `${thoughtHeadline.slice(0, 45).trimEnd()}...` : thoughtHeadline;

  return (
    <UnifiedChatCard
      kind="thinking"
      icon={streaming ? <Spinner size={12} label="Thinking" /> : null}
      verb={
        streaming
          ? "Thinking"
          : elapsedText
            ? `Thought for ${elapsedText}`
            : !expanded && shortThoughtHeadline
              ? `Thought · ${shortThoughtHeadline}`
              : "Thought"
      }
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

export function formatMillisShort(ms: number): string {
  if (ms < 1_000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1_000);
  return `${minutes}m ${seconds}s`;
}
