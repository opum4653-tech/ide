/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useState } from "react";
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
}: {
  messages: readonly ChatMessage[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const turns = useMemo(
    () =>
      messages
        .filter((m) => m.role === "user")
        .map((m, idx) => ({
          id: m.id,
          index: idx + 1,
          preview: extractPreview(m),
        })),
    [messages],
  );
  const visibleTurns = useMemo(
    () => (turns.length <= MAX_MINIMAP_TURNS ? turns : turns.slice(-MAX_MINIMAP_TURNS)),
    [turns],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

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
    (id: string) => {
      const el = scrollRef.current?.querySelector<HTMLElement>(`[data-msg-id="${id}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        setActiveId(id);
      }
    },
    [scrollRef],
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
      if (target) jumpToTurn(target.id);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeId, jumpToTurn, turns]);

  if (turns.length < 2) return null;

  return (
    <nav className="chatview__minimap" aria-label="Conversation turn navigation">
      {visibleTurns.map((turn) => {
        const isActive = turn.id === activeId;
        const isHovered = turn.id === hoveredId;
        return (
          <div
            key={turn.id}
            className="chatview__minimap-item"
            onMouseEnter={() => setHoveredId(turn.id)}
            onMouseLeave={() => setHoveredId((prev) => (prev === turn.id ? null : prev))}
          >
            <button
              type="button"
              className={
                "chatview__minimap-dot" + (isActive ? " chatview__minimap-dot--active" : "")
              }
              aria-label={`Jump to message ${turn.index}: ${turn.preview}`}
              onClick={() => jumpToTurn(turn.id)}
            />
            {isHovered && (
              <div className="chatview__minimap-tooltip" role="tooltip">
                <span className="chatview__minimap-tooltip-num">#{turn.index}</span>
                <span className="chatview__minimap-tooltip-text">{turn.preview}</span>
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
});
