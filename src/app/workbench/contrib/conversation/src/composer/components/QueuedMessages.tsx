/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { ChevronDown, ChevronUp, GripVertical, Pause, Play, Send, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { useMessageQueueStore, type QueueItem } from "@/stores/messageQueueStore";
import type { UserContentPart } from "@app/ui-state/session-store";

import { useRowPanelNav } from "../../chatview/controller/useRowPanelNav";

export interface QueuedMessagesProps {
  sessionId: string;

  onSendNow?: (text: string, content?: UserContentPart[]) => void;
}

const SUMMARY_MAX_CHARS = 60;

function SortableQueuedRow({
  item,
  index,
  onTogglePause,
  onSendNow,
  onRemove,
}: {
  item: QueueItem;
  index: number;
  onTogglePause: () => void;
  onSendNow: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition,
        zIndex: isDragging ? 2 : undefined,
        opacity: isDragging ? 0.7 : undefined,
      }}
      className={
        "composer-queued__row" +
        (item.paused ? " composer-queued__row--paused" : "") +
        (isDragging ? " composer-queued__row--dragging" : "")
      }
      role="listitem"
      data-queued-row=""
    >
      <button
        type="button"
        className="composer-queued__handle"
        aria-label="Drag to reorder queued message"
        title="Drag to reorder"
        {...attributes}
        {...listeners}
      >
        <GripVertical size={14} aria-hidden="true" />
      </button>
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
        onClick={onTogglePause}
      >
        {item.paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="composer-queued__btn"
        aria-label="Send now"
        title="Send now"
        onClick={onSendNow}
      >
        <Send size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="composer-queued__btn"
        aria-label="Remove"
        title="Remove"
        onClick={onRemove}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function QueuedMessages({ sessionId, onSendNow }: QueuedMessagesProps) {
  const queue = useMessageQueueStore((s) => s.queues[sessionId] ?? []);
  const remove = useMessageQueueStore((s) => s.remove);
  const setPaused = useMessageQueueStore((s) => s.setPaused);
  const reorder = useMessageQueueStore((s) => s.reorder);
  const [expanded, setExpanded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const hintId = useId();
  const orderedIds = useMemo(() => queue.map((item) => item.id), [queue]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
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

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = orderedIds.indexOf(String(active.id));
    const to = orderedIds.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    reorder(sessionId, from, to);
  };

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
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={orderedIds} strategy={verticalListSortingStrategy}>
            <div
              id={listId}
              className="composer-queued__list"
              role="list"
              aria-label="Queued message items"
            >
              {queue.map((item, index) => (
                <SortableQueuedRow
                  key={item.id}
                  item={item}
                  index={index}
                  onTogglePause={() => setPaused(sessionId, item.id, !item.paused)}
                  onSendNow={() => {
                    remove(sessionId, item.id);
                    if (item.content && item.content.length > 0) {
                      onSendNow?.(item.text, item.content);
                    } else {
                      onSendNow?.(item.text);
                    }
                  }}
                  onRemove={() => remove(sessionId, item.id)}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
