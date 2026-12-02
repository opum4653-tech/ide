/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import type { ChatMessage } from "@ninide/ui-state/session-store";
import { rewindExecute, rewindPoints } from "@ninide/ui-contract/pi-client";
 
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

  useEffect(() => {
    void loadPoints();
  }, [loadPoints]);

  const prevStreaming = useRef(streaming);
  useEffect(() => {
    if (prevStreaming.current && !streaming) void loadPoints();
    prevStreaming.current = streaming;
  }, [streaming, loadPoints]);

  const handleRewindTo = useCallback(
    async (promptIndex: number) => {
      if (!sessionId || streaming || rewinding || readOnlySubagent) return;
       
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

  const promptIndexByMessageId = buildPromptIndexMap(messages, validPromptIndexes);

  return {
    promptIndexByMessageId,
    handleRewindTo,
    hasRewindPoints: validPromptIndexes.size > 0,
    rewinding,
  };
}
