/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@app/nls";
import type { ChatMessage } from "@app/ui-state/session-store";
import { useSessionStore } from "@app/ui-state/session-store";
import { rewindExecute, rewindPoints } from "@app/ui-contract/pi-client";

export type UseChatViewRetryParams = {
  sessionId: string | null | undefined;
  streaming: boolean;
  readOnlySubagent: boolean;
  messages: ChatMessage[];
  onSend: (text: string) => void;
  onRewound?: () => void;
  onToast?: (msg: string) => void;
};

export type UseChatViewRetryResult = {
  retrying: boolean;
   
  handleRetry: () => Promise<void>;

  handleContinueError: () => void;
   
  handleRetryLast: () => void;
   
  handleRetryRef: React.MutableRefObject<(() => Promise<void>) | null>;
   
  messagesRef: React.MutableRefObject<ChatMessage[]>;
};

export function useChatViewRetry({
  sessionId,
  streaming,
  readOnlySubagent,
  messages,
  onSend,
  onRewound,
  onToast,
}: UseChatViewRetryParams): UseChatViewRetryResult {
  const [retrying, setRetrying] = useState(false);

  const messagesRef = useRef<ChatMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const handleRetryRef = useRef<(() => Promise<void>) | null>(null);
  handleRetryRef.current = null;

  const handleRetry = useCallback(async () => {
    if (!sessionId || streaming || retrying || readOnlySubagent) return;
    const snapshot = messagesRef.current;
    const lastUserMsg = [...snapshot].reverse().find((m) => m.role === "user");
    if (!lastUserMsg) {
      onToast?.(localize("conversation.retry.noMessage", "No message to retry"));
      return;
    }
    const userText = lastUserMsg.parts
      .filter((p) => p.kind === "text")
      .map((p) => p.text)
      .join("\n");
    if (!userText.trim()) return;

    setRetrying(true);
    useSessionStore.getState().setError(null);
    try {
      const points = await rewindPoints(sessionId);
      if (points.length === 0) {
        onSend(userText);
        return;
      }
      const lastPoint = points.reduce((a, b) =>
        b.promptIndex > a.promptIndex ? b : a,
      );
      await rewindExecute(sessionId, lastPoint.promptIndex, "conversation", true);
      onRewound?.();
      onSend(userText);
    } catch (e) {
      onToast?.(localize("conversation.retry.failed", "Retry failed: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setRetrying(false);
    }
  }, [sessionId, streaming, retrying, readOnlySubagent, onSend, onRewound, onToast]);

  handleRetryRef.current = handleRetry;

  const handleRetryLast = useCallback(() => {
    if (!sessionId || streaming) return;
    const snapshot = messagesRef.current;
    const lastUserMsg = [...snapshot].reverse().find((m) => m.role === "user");
    if (!lastUserMsg) {
      onToast?.(localize("conversation.retry.noMessage", "No message to retry"));
      return;
    }
    const userText = lastUserMsg.parts
      .filter((p) => p.kind === "text")
      .map((p) => p.text)
      .join("\n");
    if (!userText.trim()) return;
     
    useSessionStore.getState().setError(null);
    onSend(userText);
  }, [sessionId, streaming, onSend, onToast]);

  const handleContinueError = useCallback(() => {
    if (!sessionId || streaming || readOnlySubagent) return;
    const store = useSessionStore.getState();
    store.setSessionError(sessionId, null);
    store.setError(null);
    onSend("Continue");
  }, [sessionId, streaming, readOnlySubagent, onSend]);

  return { retrying, handleRetry, handleContinueError, handleRetryLast, handleRetryRef, messagesRef };
}
