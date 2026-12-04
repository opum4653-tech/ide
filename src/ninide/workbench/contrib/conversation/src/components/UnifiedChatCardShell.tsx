/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState, type ReactNode } from "react";
import { useThemeSnapshot } from "@ninide/ui-theme/client";
import type { ToolCallView } from "@ninide/ui-state/session-store";
import { formatDurationMs } from "@/lib/ui/duration";
import { ChevronRight, Folder } from "lucide-react";
import { ConversationMarkdown } from "./conversationSlots";
import type { MessagePartRenderProps } from "../parts/registryDefaults";

export interface UnifiedChatCardProps {
  kind: "thinking" | "terminal" | "tool" | "group";
  icon: ReactNode;
  verb: string;
  target?: string;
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
