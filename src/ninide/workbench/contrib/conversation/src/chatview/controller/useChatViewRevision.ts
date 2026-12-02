/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useState } from "react";
import { useSessionStore } from "@ninide/ui-state/session-store";

export type RevisionHook = {
   
  resendText: string | undefined;
  resendNonce: number;
  setResendText: (text: string | undefined) => void;
  setResendNonce: (updater: (prev: number) => number) => void;

  setEditResendOriginId: (id: string | null) => void;

  handleStepRevision: (messageId: string, direction: -1 | 1) => void;
  handleEditResend: (text: string) => void;
  handleInlineResend: (messageId: string, text: string) => void;

  handleEditAssistantMessage: (messageId: string, newMarkdown: string) => void;
  handleResendAfterAssistantEdit: (messageId: string) => void;

};

export function useChatViewRevision({
  handleRetryRef,
}: {
  handleRetryRef: React.MutableRefObject<(() => void | Promise<void>) | null>;
}): RevisionHook {

  const [editResendOriginId, setEditResendOriginId] = useState<string | null>(null);
   
  const [resendText, setResendText] = useState<string | undefined>(undefined);
  const [resendNonce, setResendNonce] = useState(0);

  const handleStepRevision = useCallback((messageId: string, direction: -1 | 1) => {
    const s = useSessionStore.getState();
    const msg = s.messages.find((m) => m.id === messageId);
    if (!msg || !msg.revisions || msg.revisions.length === 0) return;
    const cur = Math.min(Math.max(1, msg.activeRevision ?? msg.revisions.length), msg.revisions.length);
    s.setActiveRevision(messageId, cur + direction);
  }, []);

  const handleEditResend = useCallback(
    (text: string) => {
      if (!text.trim()) return;

      if (editResendOriginId) {
        useSessionStore.getState().appendUserRevision(editResendOriginId, text);
      }
      setResendText(text);
      setResendNonce((n) => n + 1);
    },
    [editResendOriginId],
  );

  const handleInlineResend = useCallback((messageId: string, text: string) => {
    if (!text.trim()) return;
    useSessionStore.getState().appendUserRevision(messageId, text);
    setResendText(text);
    setResendNonce((n) => n + 1);
  }, []);

  const handleEditAssistantMessage = useCallback(
    (messageId: string, newMarkdown: string) => {
      useSessionStore.getState().editAssistantMessage(messageId, newMarkdown);
    },
    [],
  );

  const handleResendAfterAssistantEdit = useCallback((_messageId: string) => {
    if (handleRetryRef.current) {
      void handleRetryRef.current();
    }
  }, [handleRetryRef]);

  return {
    resendText,
    resendNonce,
    setResendText,
    setResendNonce,
    setEditResendOriginId,
    handleStepRevision,
    handleEditResend,
    handleInlineResend,
    handleEditAssistantMessage,
    handleResendAfterAssistantEdit,
  };
}
