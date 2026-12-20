/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ChevronDown, ChevronUp, Pause, Play, Send, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { useMessageQueueStore } from "@/stores/messageQueueStore";
import type { UserContentPart } from "@app/ui-state/session-store";

import { useRowPanelNav } from "../../chatview/controller/useRowPanelNav";

export interface QueuedMessagesProps {
  sessionId: string;

  onSendNow?: (text: string, content?: UserContentPart[]) => void;
}

const SUMMARY_MAX_CHARS = 60;

export function QueuedMessages({ sessionId, onSendNow }: QueuedMessagesProps) {
  const queue = useMessageQueueStore((s) => s.queues[sessionId] ?? []);
  const remove = useMessageQueueStore((s) => s.remove);
  const setPaused = useMessageQueueStore((s) => s.setPaused);
  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const hintId = useId();
  useRowPanelNav({
    containerRef,
    rowSelector: "[data-queued-nav]",
    enabled: expanded,
  });

  useEffect(() => {
    if (queue.length === 0) {
      setExpanded(false);
    }
  }, [queue.length]);

  if (queue.length === 0) return null;

  return (
    <div
      ref={containerRef}
      className={"composer-queued" + (expanded ? " composer-queued--open" : "")}
      role="region"
      aria-label="Queued messages"
      data-testid="composer-queued"
    >
      <button
        type="button"
        className="composer-queued__head"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-describedby={hintId}
        title={expanded ? "Collapse queued messages" : "Expand queued messages"}
      >
        <span className="composer-queued__meta">
          <span className="composer-queued__title">Queued Messages</span>
          <span className="composer-queued__count" data-testid="composer-queued-count">
            {queue.length}
          </span>
          <span id={hintId} className="composer-queued__hint">
            Sends after assistant finishes
          </span>
        </span>
        <span className="composer-queued__chevron" aria-hidden="true">
          {expanded ? (
            <ChevronDown size={14} strokeWidth={1.75} />
          ) : (
            <ChevronUp size={14} strokeWidth={1.75} />
          )}
        </span>
      </button>
      {expanded && (
        <div
          id={listId}
          className="composer-queued__list"
          role="list"
          aria-label="Queued message items"
        >
          {queue.map((item, index) => (
            <div
              key={item.id}
              className={"composer-queued__row" + (item.paused ? " composer-queued__row--paused" : "")}
              role="listitem"
              data-queued-row=""
            >
              <span className="composer-queued__index">{index + 1}</span>
              <span className="composer-queued__summary" title={item.text}>
                {item.text.length > SUMMARY_MAX_CHARS
                  ? `${item.text.slice(0, SUMMARY_MAX_CHARS)}…`
                  : item.text}
              </span>
              <button
                type="button"
                className="composer-queued__btn"
                data-queued-nav=""
                aria-label={item.paused ? "Resume" : "Pause"}
                title={item.paused ? "Resume" : "Pause"}
                onClick={() => setPaused(sessionId, item.id, !item.paused)}
              >
                {item.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
              </button>
              <button
                type="button"
                className="composer-queued__btn"
                aria-label="Send now"
                title="Send now"
                onClick={() => {
                  remove(sessionId, item.id);
                  if (item.content && item.content.length > 0) {
                    onSendNow?.(item.text, item.content);
                  } else {
                    onSendNow?.(item.text);
                  }
                }}
              >
                <Send size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="composer-queued__btn"
                aria-label="Remove"
                title="Remove"
                onClick={() => remove(sessionId, item.id)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
