/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { localize } from "@ninide/nls";
import { useMessageQueueStore, type QueueItem } from "@/stores/messageQueueStore";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  XCloseIcon,
  PauseIcon,
  PlayIcon,
} from "@ninide/ui-primitives/icons";

export interface QueuePanelProps {
  sessionId: string;
   
  onSendNow?: (text: string) => void;
}

export function QueuePanel({ sessionId, onSendNow }: QueuePanelProps) {
  const queue = useMessageQueueStore((s) => s.queues[sessionId] ?? []);
  const remove = useMessageQueueStore((s) => s.remove);
  const reorder = useMessageQueueStore((s) => s.reorder);
  const setPaused = useMessageQueueStore((s) => s.setPaused);
  const update = useMessageQueueStore((s) => s.update);

  if (queue.length === 0) return null;

  return (
    <div className="queue-panel" role="list" aria-label={localize("automation.queue.ariaLabel", "Pending Message Queue")}>
      <div className="queue-panel__head">
        <span>{localize("automation.queue.title", "Pending Queue ({0})", queue.length)}</span>
        <span className="queue-panel__hint">{localize("automation.queue.hint", "Automatically sends the next message after the agent finishes replying")}</span>
      </div>
      {queue.map((item, idx) => (
        <QueueRow
          key={item.id}
          sessionId={sessionId}
          item={item}
          index={idx}
          total={queue.length}
          onRemove={() => remove(sessionId, item.id)}
          onUp={() => reorder(sessionId, idx, idx - 1)}
          onDown={() => reorder(sessionId, idx, idx + 1)}
          onTogglePause={() => setPaused(sessionId, item.id, !item.paused)}
          onCommitEdit={(text) => update(sessionId, item.id, text)}
          onSendNow={() => {
            remove(sessionId, item.id);
            onSendNow?.(item.text);
          }}
        />
      ))}
    </div>
  );
}

interface QueueRowProps {
  sessionId: string;
  item: QueueItem;
  index: number;
  total: number;
  onRemove: () => void;
  onUp: () => void;
  onDown: () => void;
  onTogglePause: () => void;
  onCommitEdit: (text: string) => void;
  onSendNow: () => void;
}

function QueueRow({
  item,
  index,
  total,
  onRemove,
  onUp,
  onDown,
  onTogglePause,
  onCommitEdit,
  onSendNow,
}: QueueRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.text);
  const paused = item.paused;

  const commit = () => {
    const t = draft.trim();
    if (t) onCommitEdit(t);
    else onRemove();
    setEditing(false);
  };

  return (
    <div
      className={"queue-row" + (paused ? " queue-row--paused" : "")}
      role="listitem"
    >
      <span className="queue-row__index">{index + 1}</span>
      {editing ? (
        <textarea
          className="queue-row__edit"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              setDraft(item.text);
              setEditing(false);
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="queue-row__text"
          title={localize("automation.queue.clickToEdit", "Click to edit")}
          onClick={() => {
            setDraft(item.text);
            setEditing(true);
          }}
        >
          {item.text}
        </button>
      )}
      <span className="queue-row__actions">
        <button
          type="button"
          className="queue-row__btn"
          onClick={onUp}
          disabled={index === 0}
          title={localize("automation.common.moveUp", "Move up")}
          aria-label={localize("automation.common.moveUp", "Move up")}
        >
          <ChevronLeftIcon size="sm" />
        </button>
        <button
          type="button"
          className="queue-row__btn"
          onClick={onDown}
          disabled={index === total - 1}
          title={localize("automation.common.moveDown", "Move down")}
          aria-label={localize("automation.common.moveDown", "Move down")}
        >
          <ChevronRightIcon size="sm" />
        </button>
        <button
          type="button"
          className="queue-row__btn"
          onClick={onTogglePause}
          title={paused ? localize("automation.queue.resume", "Resume") : localize("automation.queue.pause", "Pause")}
          aria-label={paused ? localize("automation.queue.resume", "Resume") : localize("automation.queue.pause", "Pause")}
          aria-pressed={paused}
        >
          {paused ? <PlayIcon size="sm" /> : <PauseIcon size="sm" />}
        </button>
        <button
          type="button"
          className="queue-row__btn queue-row__btn--send"
          onClick={onSendNow}
          disabled={paused}
          title={localize("automation.queue.sendNowTitle", "Send immediately")}
          aria-label={localize("automation.queue.sendNowTitle", "Send immediately")}
        >
          {localize("automation.queue.send", "Send")}
        </button>
        <button
          type="button"
          className="queue-row__btn"
          onClick={onRemove}
          title={localize("automation.common.delete", "Delete")}
          aria-label={localize("automation.common.delete", "Delete")}
        >
          <XCloseIcon size="sm" />
        </button>
      </span>
    </div>
  );
}
