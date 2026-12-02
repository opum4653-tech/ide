/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useRef } from "react";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import { useRowPanelNav } from "../../chatview/controller/useRowPanelNav";
import {
  XCloseIcon,
  PauseIcon,
  PlayIcon,
  SendPlaneIcon,
} from "@ninide/ui-primitives/icons";

export interface QueuedMessagesProps {
  sessionId: string;
   
  onSendNow?: (text: string) => void;
}

const SUMMARY_MAX_CHARS = 60;

export function QueuedMessages({ sessionId, onSendNow }: QueuedMessagesProps) {
  const queue = useMessageQueueStore((s) => s.queues[sessionId] ?? []);
  const remove = useMessageQueueStore((s) => s.remove);
  const setPaused = useMessageQueueStore((s) => s.setPaused);
  const containerRef = useRef<HTMLDivElement>(null);
  useRowPanelNav({ containerRef, rowSelector: "[data-queued-row]" });

  if (queue.length === 0) return null;

  return (
    <div
      ref={containerRef}
      className="composer-queued"
      role="listbox"
      aria-label="Queued messages"
      aria-describedby="composer-queued-hint"
    >
      <div className="composer-queued__head">
        <span>{queue.length} queued {queue.length === 1 ? "message" : "messages"}</span>
        <span id="composer-queued-hint" className="composer-queued__hint">Messages are sent automatically when the assistant is ready.</span>
      </div>
      {queue.map((item, index) => (
        <div
          key={item.id}
          className={"composer-queued__row" + (item.paused ? " composer-queued__row--paused" : "")}
          role="option"
          aria-selected={false}
          data-queued-row=""
          tabIndex={0}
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
            aria-label={item.paused ? "Resume" : "Pause"}
            title={item.paused ? "Resume" : "Pause"}
            onClick={() => setPaused(sessionId, item.id, !item.paused)}
          >
            {item.paused ? <PlayIcon size="sm" /> : <PauseIcon size="sm" />}
          </button>
          <button
            type="button"
            className="composer-queued__btn"
            aria-label="Send now"
            title="Send now"
            onClick={() => {
              remove(sessionId, item.id);
              onSendNow?.(item.text);
            }}
          >
            <SendPlaneIcon size="sm" />
          </button>
          <button
            type="button"
            className="composer-queued__btn"
            aria-label="Remove"
            title="Remove"
            onClick={() => remove(sessionId, item.id)}
          >
            <XCloseIcon size="sm" />
          </button>
        </div>
      ))}
    </div>
  );
}
