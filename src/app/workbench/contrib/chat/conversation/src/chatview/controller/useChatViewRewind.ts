/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@app/nls";
import { confirm } from "@app/platform/electronApi";
import { useSessionStore, type ChatMessage } from "@app/state/sessionStore";
import { rewindExecute, rewindPoints } from "@app/contract/ninsorAgentClient";
 
import {
  buildPromptIndexMap,
  userTextForPromptIndex,
} from "@/lib/ui/rewindUtils";

export { buildPromptIndexMap, userTextForPromptIndex };

export type UseChatViewRewindParams = {
  sessionId: string | null | undefined;
  streaming: boolean;
   
  readOnlySubagent: boolean;
  messages: ChatMessage[];
  onSend: (text: string) => void;
  onRewound?: () => void;
  onToast?: (msg: string) => void;
};

export type UseChatViewRewindResult = {
   
  promptIndexByMessageId: ReadonlyMap<string, number>;
   
  handleRewindTo: (promptIndex: number) => Promise<void>;

  handleEditAndResend: (messageId: string, newText: string) => Promise<boolean>;
   
  hasRewindPoints: boolean;
   
  rewinding: boolean;
};

export function useChatViewRewind({
  sessionId,
  streaming,
  readOnlySubagent,
  messages,
  onSend,
  onRewound,
  onToast,
}: UseChatViewRewindParams): UseChatViewRewindResult {
  const [validPromptIndexes, setValidPromptIndexes] = useState<ReadonlySet<number>>(
    () => new Set<number>(),
  );
  const [rewinding, setRewinding] = useState(false);

  const messagesRef = useRef<ChatMessage[]>(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const loadPoints = useCallback(async () => {
    if (!sessionId || sessionId.startsWith("__pending_")) {
      setValidPromptIndexes(new Set<number>());
      return;
    }
    try {
      const points = await rewindPoints(sessionId);
      setValidPromptIndexes(new Set(points.map((p) => p.promptIndex)));
    } catch {
       
      setValidPromptIndexes(new Set<number>());
    }
  }, [sessionId]);

  const userMessageCount = messages.reduce((acc, m) => (m.role === "user" ? acc + 1 : acc), 0);
  useEffect(() => {
    if (!streaming) void loadPoints();
  }, [loadPoints, streaming, userMessageCount]);

  const handleRewindTo = useCallback(
    async (promptIndex: number) => {
      if (!sessionId || streaming || rewinding || readOnlySubagent) return;
      const ok = await confirm(
        localize("conversation.rewind.confirmTitle", "Undo and resend this message?"),
        {
          tone: "warning",
          description: localize(
            "conversation.rewind.confirmDesc",
            "Rewinding to this message will revert subsequent conversation turns and restore any file changes made after it, then resend your prompt.",
          ),
          confirmLabel: localize("conversation.rewind.confirmAction", "Undo & Resend"),
          cancelLabel: localize("common.cancel", "Cancel"),
        },
      );
      if (!ok) return;

      const userText = userTextForPromptIndex(messagesRef.current, promptIndex);
      setRewinding(true);
      try {
        await rewindExecute(sessionId, promptIndex, "conversation", true);
        onRewound?.();
        if (userText.trim()) onSend(userText);
      } catch (e) {
        onToast?.(localize("conversation.rewind.failed", "Rewind failed: {0}", String(e).replace(/^Error:\s*/, "")));
        throw e;
      } finally {
        setRewinding(false);
      }
    },
    [sessionId, streaming, rewinding, readOnlySubagent, onSend, onRewound, onToast],
  );

  const handleEditAndResend = useCallback(
    async (messageId: string, newText: string): Promise<boolean> => {
      const trimmed = newText.trim();
      if (!trimmed || streaming || rewinding || readOnlySubagent) return false;

      let promptIndex = -1;
      let userOrdinal = -1;
      let msgIndex = -1;
      const list = messagesRef.current;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (m.role === "user") {
          userOrdinal += 1;
          if (m.id === messageId) {
            promptIndex = userOrdinal;
            msgIndex = i;
            break;
          }
        }
      }

      const hasSubsequentMessages = msgIndex >= 0 && msgIndex < list.length - 1;
      const hasCheckpoint = promptIndex >= 0 && validPromptIndexes.has(promptIndex);

      if (hasSubsequentMessages || hasCheckpoint) {
        const ok = await confirm(
          localize("conversation.editResend.confirmTitle", "Restore files and resend?"),
          {
            tone: "warning",
            description: localize(
              "conversation.editResend.confirmDesc",
              "Editing this message will revert the conversation and restore any file changes made after it, then send your updated message.",
            ),
            confirmLabel: localize("conversation.editResend.confirmAction", "Restore & Send"),
            cancelLabel: localize("common.cancel", "Cancel"),
          },
        );
        if (!ok) return false;
      }

      if (sessionId && !sessionId.startsWith("__pending_") && hasCheckpoint) {
        setRewinding(true);
        try {
          await rewindExecute(sessionId, promptIndex, "conversation", true);
          onRewound?.();
          onSend(trimmed);
          return true;
        } catch (e) {
          onToast?.(
            localize(
              "conversation.rewind.failed",
              "Rewind failed: {0}",
              String(e).replace(/^Error:\s*/, ""),
            ),
          );
          return false;
        } finally {
          setRewinding(false);
        }
      }

      useSessionStore.getState().appendUserRevision(messageId, trimmed);
      onSend(trimmed);
      return true;
    },
    [sessionId, streaming, rewinding, readOnlySubagent, validPromptIndexes, onSend, onRewound, onToast],
  );

  const promptIndexByMessageId = buildPromptIndexMap(messages, validPromptIndexes);

  return {
    promptIndexByMessageId,
    handleRewindTo,
    handleEditAndResend,
    hasRewindPoints: validPromptIndexes.size > 0,
    rewinding,
  };
}
