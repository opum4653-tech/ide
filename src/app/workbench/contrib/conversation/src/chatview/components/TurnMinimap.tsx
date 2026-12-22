/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DropdownMenu, DropdownMenuDivider } from "@app/ui-primitives";
import type { ChatMessage } from "@app/ui-state/session-store";

function extractPreview(msg: ChatMessage): string {
  const raw = Array.isArray(msg.parts)
    ? msg.parts
        .map((part) =>
          part && typeof part === "object" && "text" in part && typeof part.text === "string"
            ? part.text
            : "",
        )
        .join(" ")
    : "";
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "Message";
  return cleaned.length > 72 ? `${cleaned.slice(0, 72)}…` : cleaned;
}

export const MAX_MINIMAP_TURNS = 24;

export const TurnMinimap = memo(function TurnMinimap({
  messages,
  scrollRef,
  onJumpToTurn,
  sessionTitle,
}: {
  messages: readonly ChatMessage[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onJumpToTurn?: (id: string, messageIndex: number) => void;
  sessionTitle?: string;
}) {
  const turns = useMemo(
    () => {
      let turnIndex = 0;
      return messages.flatMap((m, messageIndex) => {
        if (m.role !== "user") return [];
        turnIndex += 1;
        return [{
          id: m.id,
          index: turnIndex,
          messageIndex,
          preview: extractPreview(m),
        }];
      });
    },
    [messages],
  );
  const visibleTurns = useMemo(
    () => (turns.length <= MAX_MINIMAP_TURNS ? turns : turns.slice(-MAX_MINIMAP_TURNS)),
    [turns],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuAnchorRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setMenuOpen(false);
    }, 220);
  }, [clearCloseTimer]);

  const openHistory = useCallback(
    (anchor: HTMLElement) => {
      clearCloseTimer();
      menuAnchorRef.current = anchor;
      setMenuOpen(true);
    },
    [clearCloseTimer],
  );

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container || turns.length < 2) {
      setActiveId(null);
      return;
    }

    const updateActive = () => {
      const containerTop = container.getBoundingClientRect().top;
      let bestId: string | null = visibleTurns[0]?.id ?? null;
      let bestDist = Infinity;
      for (const turn of visibleTurns) {
        const el = container.querySelector<HTMLElement>(`[data-msg-id="${turn.id}"]`);
        if (!el) continue;
        const dist = Math.abs(el.getBoundingClientRect().top - containerTop - 40);
        if (dist < bestDist) {
          bestDist = dist;
          bestId = turn.id;
        }
      }
      setActiveId(bestId);
    };

    updateActive();
    container.addEventListener("scroll", updateActive, { passive: true });
    return () => container.removeEventListener("scroll", updateActive);
  }, [scrollRef, turns.length, visibleTurns]);

  const jumpToTurn = useCallback(
    (id: string, messageIndex: number) => {
      if (onJumpToTurn) {
        onJumpToTurn(id, messageIndex);
      } else {
        const el = scrollRef.current?.querySelector<HTMLElement>(`[data-msg-id="${id}"]`);
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      setActiveId(id);
      clearCloseTimer();
      setMenuOpen(false);
    },
    [scrollRef, onJumpToTurn, clearCloseTimer],
  );

  useEffect(() => {
    if (turns.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const currentIdx = turns.findIndex((t) => t.id === activeId);
      const nextIdx =
        event.key === "ArrowUp"
          ? Math.max(0, (currentIdx >= 0 ? currentIdx : turns.length - 1) - 1)
          : Math.min(turns.length - 1, (currentIdx >= 0 ? currentIdx : 0) + 1);
      const target = turns[nextIdx];
      if (target) jumpToTurn(target.id, target.messageIndex);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeId, jumpToTurn, turns]);

  if (turns.length < 2) return null;

  return (
    <>
      <nav className="chatview__minimap" aria-label="Conversation turn navigation">
        {visibleTurns.map((turn) => {
          const isActive = turn.id === activeId;
          return (
            <div key={turn.id} className="chatview__minimap-item">
              <button
                type="button"
                className={
                  "chatview__minimap-dot" + (isActive ? " chatview__minimap-dot--active" : "")
                }
                aria-label={`Jump to message ${turn.index}: ${turn.preview}`}
                onMouseEnter={(event) => openHistory(event.currentTarget)}
                onMouseLeave={scheduleClose}
                onClick={() => jumpToTurn(turn.id, turn.messageIndex)}
              />
            </div>
          );
        })}
      </nav>
      <DropdownMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        onClose={() => {
          clearCloseTimer();
          setMenuOpen(false);
        }}
        anchorRef={menuAnchorRef}
        preferredPosition="right"
        align="left"
        ariaLabel="Conversation history"
        className="app-dropdown--compact"
      >
        <div
          className="app-dropdown__heading"
          title={sessionTitle || "Conversation history"}
          onMouseEnter={clearCloseTimer}
          onMouseLeave={scheduleClose}
        >
          {sessionTitle || "Conversation history"}
        </div>
        <DropdownMenuDivider />
        {turns.map((turn) => (
          <button
            key={turn.id}
            type="button"
            role="menuitem"
            className={
              "app-dropdown__item" +
              (turn.id === activeId ? " app-dropdown__item--active" : "")
            }
            title={`#${turn.index} ${turn.preview}`}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
            onClick={() => jumpToTurn(turn.id, turn.messageIndex)}
          >
            <span className="app-dropdown__item-label">
              #{turn.index} {turn.preview}
            </span>
          </button>
        ))}
      </DropdownMenu>
    </>
  );
});
