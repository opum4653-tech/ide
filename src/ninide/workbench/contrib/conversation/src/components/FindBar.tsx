/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  XCloseIcon,
} from "@ninide/ui-primitives/icons";
import { matchesQuery, extractPlainText } from "@/lib/files/extractText";
import type { ChatMessage } from "@ninide/ui-state/session-store";

interface FindBarProps {
   
  messages: ChatMessage[];
   
  open: boolean;
   
  onClose: () => void;
   
  onActiveChange?: (messageId: string | null) => void;
   
  onHitsChange?: (hitIds: string[]) => void;
}

export function FindBar({ messages, open, onClose, onActiveChange, onHitsChange }: FindBarProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const hitIds = useMemo(() => {
    if (!query) return [] as string[];
    return messages
      .filter((m) => matchesQuery(extractForSearch(m), query))
      .map((m) => m.id);
  }, [messages, query]);

  const total = hitIds.length;
  const currentId = total > 0 ? hitIds[activeIdx] : null;

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    setActiveIdx((i) => (total === 0 ? 0 : Math.min(i, total - 1)));
  }, [total]);

  useEffect(() => {
    onActiveChange?.(currentId);
  }, [currentId, onActiveChange]);

  useEffect(() => {
    onHitsChange?.(hitIds);
  }, [hitIds, onHitsChange]);

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(t);
    } else {
       
      setQuery("");
    }
  }, [open]);

  const step = useCallback(
    (dir: 1 | -1) => {
      if (total === 0) return;
      setActiveIdx((i) => (i + dir + total) % total);
    },
    [total],
  );

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "g") return;
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, step]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  if (!open) return null;

  return (
    <div className="findbar" role="search">
      <input
        ref={inputRef}
        className="findbar__input"
        type="text"
        value={query}
        placeholder="Find in this conversation…"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
        aria-label="Find"
      />
      <span className="findbar__count">
        {query ? (total > 0 ? `${activeIdx + 1}/${total}` : "0/0") : ""}
      </span>
      <button
        type="button"
        className="findbar__btn"
        onClick={() => step(-1)}
        disabled={total === 0}
        title="Previous (Shift+Enter)"
        aria-label="Previous"
      >
        <ChevronLeftIcon size="sm" />
      </button>
      <button
        type="button"
        className="findbar__btn"
        onClick={() => step(1)}
        disabled={total === 0}
        title="Next (Enter)"
        aria-label="Next"
      >
        <ChevronDownIcon size="sm" />
      </button>
      <button
        type="button"
        className="findbar__btn"
        onClick={onClose}
        title="Close (Esc)"
        aria-label="Close search"
      >
        <XCloseIcon size="sm" />
      </button>
    </div>
  );
}

function extractForSearch(m: ChatMessage): string {
  return extractPlainText(m);
}

export function isFindHit(hitIds: string[], messageId: string): boolean {
  return hitIds.includes(messageId);
}
