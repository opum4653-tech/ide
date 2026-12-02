/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

const PIN_THRESHOLD = 32;  

export type UseChatViewStreamingParams = {
  streaming: boolean;
   
  streamingMessageId: string | null;
   
  scrollRef: RefObject<HTMLDivElement | null>;

  messages: unknown;
};

export type UseChatViewStreamingResult = {
  turnStartRef: RefObject<number | null>;
  unreadCount: number;
  setUnreadCount: (n: number) => void;
  pinnedRef: RefObject<boolean>;
  handleJumpToBottom: () => void;
};

export function useChatViewStreaming({
  streaming,
  streamingMessageId,
  scrollRef,
  messages,
}: UseChatViewStreamingParams): UseChatViewStreamingResult {
  const turnStartRef = useRef<number | null>(null);
  const pinnedRef = useRef(true);

  const userScrolledRef = useRef(false);
  const programmaticScrollTopRef = useRef<number | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  const autoScrollToBottom = (el: HTMLElement) => {
    el.scrollTop = el.scrollHeight;

    programmaticScrollTopRef.current = el.scrollTop;
  };

  useEffect(() => {
    if (streaming) {
      if (turnStartRef.current === null) turnStartRef.current = Date.now();
    } else {
      turnStartRef.current = null;
    }
  }, [streaming]);

  useEffect(() => {
    if (streamingMessageId) {
      pinnedRef.current = true;
      setUnreadCount(0);
    }
  }, [streamingMessageId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const recomputePinned = (cause: "initial" | "resize" | "scroll") => {

      if (cause === "scroll") {
        const programmatic = programmaticScrollTopRef.current !== null
          && el.scrollTop === programmaticScrollTopRef.current;
        if (!programmatic) userScrolledRef.current = true;
        programmaticScrollTopRef.current = null;
      }
      pinnedRef.current =
        el.scrollHeight - el.scrollTop - el.clientHeight <= PIN_THRESHOLD;
      if (pinnedRef.current) setUnreadCount(0);
    };
    const onScroll = () => recomputePinned("scroll");
    recomputePinned("initial");
    el.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => recomputePinned("resize"));
      ro.observe(el);
    }
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [scrollRef]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const scrollable = el.scrollHeight - el.clientHeight > PIN_THRESHOLD;
    if (!scrollable) {
      setUnreadCount(0);
      return;
    }
    if (pinnedRef.current || !userScrolledRef.current) {

      autoScrollToBottom(el);
      if (!userScrolledRef.current) setUnreadCount(0);
    } else {
      setUnreadCount((c) => c + 1);
    }
  }, [messages, scrollRef]);

  const handleJumpToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    autoScrollToBottom(el);
    pinnedRef.current = true;
    setUnreadCount(0);
  }, [scrollRef]);

  return {
    turnStartRef,
    unreadCount,
    setUnreadCount,
    pinnedRef,
    handleJumpToBottom,
  };
}
