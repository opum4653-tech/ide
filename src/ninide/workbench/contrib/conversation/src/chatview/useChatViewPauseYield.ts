/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import {
  requestYield,
  clearYield,
  confirmYielded,
  isYielded,
  createYieldStore,
} from "@ninide/ui-contract/yield-state";

export type UseChatViewPauseYieldParams = {
  sessionId: string | null | undefined;
  streaming: boolean;
   
  onCancel: () => void;
   
  onSend: (text: string) => void;
  onToast?: (text: string) => void;
};

export type UseChatViewPauseYieldResult = {
  yielded: boolean;
  handlePause: () => void;
  handleResume: () => void;
  handleResumeAndContinue: () => void;
};

export function useChatViewPauseYield({
  sessionId,
  streaming,
  onCancel,
  onSend,
  onToast,
}: UseChatViewPauseYieldParams): UseChatViewPauseYieldResult {
  const [yieldStore, setYieldStore] = useState(() => createYieldStore());

  const yielded = sessionId ? isYielded(yieldStore, sessionId) : false;

  useEffect(() => {
    if (!sessionId) return;
    if (!streaming) {
      setYieldStore((s) => confirmYielded(s, sessionId));
    }
  }, [sessionId, streaming]);

  const handlePause = useCallback(() => {
    if (!sessionId || !streaming) return;
    setYieldStore((s) => requestYield(s, sessionId));
     
    onCancel();
  }, [sessionId, streaming, onCancel]);

  const handleResume = useCallback(() => {
    if (!sessionId) return;
    setYieldStore((s) => clearYield(s, sessionId));
    onToast?.("已恢复(可继续发送消息)");
  }, [sessionId, onToast]);

  const handleResumeAndContinue = useCallback(() => {
    if (!sessionId) return;
    setYieldStore((s) => clearYield(s, sessionId));
    onSend("请继续。");
    onToast?.("已恢复并继续生成");
  }, [sessionId, onSend, onToast]);

  return {
    yielded,
    handlePause,
    handleResume,
    handleResumeAndContinue,
  };
}
