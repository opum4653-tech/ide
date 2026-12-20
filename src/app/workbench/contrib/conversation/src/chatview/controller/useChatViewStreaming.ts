/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefCallback, type RefObject } from "react";
import { useStickToBottom } from "use-stick-to-bottom";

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
  stickScrollRef: RefCallback<HTMLDivElement>;
  stickContentRef: RefCallback<HTMLDivElement>;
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
  const lastUnreadCountedIdRef = useRef<string | null>(null);
  const prevMessageCountRef = useRef<number>(Array.isArray(messages) ? messages.length : 0);
  const [unreadCount, setUnreadCount] = useState(0);

  const stick = useStickToBottom({ resize: "instant", initial: "instant" });

  useEffect(() => {
    pinnedRef.current = stick.isAtBottom;
  }, [stick.isAtBottom]);

  const stickScrollRef = useCallback<RefCallback<HTMLDivElement>>(
    (el) => {
      (scrollRef as MutableRefObject<HTMLDivElement | null>).current = el;
      stick.scrollRef(el);
    },
    [scrollRef, stick.scrollRef],
  );

  const stickContentRef = useCallback<RefCallback<HTMLDivElement>>(
    (el) => {
      if (typeof ResizeObserver !== "undefined") stick.contentRef(el);
    },
    [stick.contentRef],
  );

  useEffect(() => {
    if (streaming) {
      if (turnStartRef.current === null) turnStartRef.current = Date.now();
    } else {
      turnStartRef.current = null;
    }
  }, [streaming]);

  useEffect(() => {
    if (streamingMessageId) {
      setUnreadCount(0);
    }
  }, [streamingMessageId]);

  useEffect(() => {
    const currentCount = Array.isArray(messages) ? messages.length : 0;
    const addedCount = Math.max(0, currentCount - prevMessageCountRef.current);
    prevMessageCountRef.current = currentCount;
    if (stick.isAtBottom) {
      setUnreadCount((prev) => (prev === 0 ? prev : 0));
      return;
    }
    if (streamingMessageId && lastUnreadCountedIdRef.current !== streamingMessageId) {
      lastUnreadCountedIdRef.current = streamingMessageId;
      setUnreadCount((c) => c + 1);
    } else if (!streamingMessageId && addedCount > 0) {
      setUnreadCount((c) => c + addedCount);
    }
  }, [messages, stick.isAtBottom, streamingMessageId]);

  const handleJumpToBottom = useCallback(() => {
    lastUnreadCountedIdRef.current = null;
    void stick.scrollToBottom("instant");
    setUnreadCount(0);
  }, [stick]);

  return {
    turnStartRef,
    unreadCount,
    setUnreadCount,
    pinnedRef,
    stickScrollRef,
    stickContentRef,
    handleJumpToBottom,
  };
}
