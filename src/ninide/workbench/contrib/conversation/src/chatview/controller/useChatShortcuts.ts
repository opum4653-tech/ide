/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback } from "react";
import { useShortcut } from "@ninide/ui-shell";
import type { ChatMessage } from "@ninide/ui-state/session-store";
import { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "../../controller/personaMarkers";

function messagePlainText(message: ChatMessage): string {
  return message.parts
    .filter((part) => part.kind === "text")
    .map((part) => (message.role === "user" ? stripPersona(part.text) : part.text))
    .join("\n")
    .trim();
}

function stripPersona(text: string): string {
  const begin = text.indexOf(EXPERT_PERSONA_BEGIN);
  if (begin === -1) return text;
  const end = text.indexOf(EXPERT_PERSONA_END, begin);
  if (end === -1) return text;
  return (text.slice(0, begin) + text.slice(end + EXPERT_PERSONA_END.length).replace(/^\n+/, "")).trim();
}

function lastUserText(messages: readonly ChatMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role !== "user") continue;
    const text = messagePlainText(message);
    if (text) return text;
  }
  return null;
}

export interface UseChatShortcutsOptions {
  messages: readonly ChatMessage[];
  streaming: boolean;
  sessionId?: string;
  onSend: (text: string) => void;
  onPause: () => void;
   
  onPrefillComposer: (text: string) => void;

  onClearComposer?: () => void;
  enabled?: boolean;
}

export function useChatShortcuts(options: UseChatShortcutsOptions): void {
  const {
    messages,
    streaming,
    sessionId,
    onSend,
    onPause,
    onPrefillComposer,
    onClearComposer,
    enabled = true,
  } = options;

  const whenSession = useCallback(() => Boolean(sessionId), [sessionId]);

  useShortcut(
    { mod: true, key: "r", when: () => enabled && whenSession() && !streaming },
    () => {
      const text = lastUserText(messages);
      if (text) onSend(text);
    },
  );

  useShortcut(
    { mod: true, key: "e", when: () => enabled && whenSession() && !streaming },
    () => {
      const text = lastUserText(messages);
      if (text) onPrefillComposer(text);
    },
  );

  useShortcut(
    { mod: true, key: "p", when: () => enabled && streaming },
    () => {
      onPause();
    },
  );

  useShortcut(
    { mod: true, key: "l", when: () => Boolean(onClearComposer) && enabled && whenSession() },
    () => {
      onClearComposer?.();
    },
  );

}
