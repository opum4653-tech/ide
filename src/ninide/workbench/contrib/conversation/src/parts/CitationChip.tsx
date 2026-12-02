/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useContext } from "react";
import { createContext } from "react";
import type { ReactNode } from "react";
import { Hash } from "lucide-react";

export type Citation = {
  id: string;
  title: string;
   
  locator?: string;
};

export type CitationResolver = (id: string) => Citation | undefined;

type ChatCitationContextValue = {
  resolve: CitationResolver | undefined;
};

const ChatCitationContext = createContext<ChatCitationContextValue>({
  resolve: undefined,
});

export type ChatCitationProviderProps = {
  resolve?: CitationResolver;
  children: ReactNode;
};

export function ChatCitationProvider({ resolve, children }: ChatCitationProviderProps) {
  return (
    <ChatCitationContext.Provider value={{ resolve }}>
      {children}
    </ChatCitationContext.Provider>
  );
}

export function useCitationResolver(): CitationResolver | undefined {
  return useContext(ChatCitationContext).resolve;
}

export type CitationChipProps = {
  sourceId: string;
  onSelect?: (citation: Citation) => void;
};

function CitationChipInner({ sourceId, onSelect }: CitationChipProps) {
  const resolver = useCitationResolver();
  const resolved = resolver?.(sourceId);
  const label = resolved?.title ?? sourceId;
  const handleClick = () => {
    if (resolved) onSelect?.(resolved);
  };
  return (
    <button
      type="button"
      className="citation-chip"
      data-citation-id={sourceId}
      data-citation-resolved={resolved ? "true" : "false"}
      title={resolved?.locator ? `${label} — ${resolved.locator}` : label}
      onClick={handleClick}
    >
      <Hash size={11} strokeWidth={2} aria-hidden="true" className="citation-chip__icon" />
      <span className="citation-chip__label">{label}</span>
    </button>
  );
}

export const CitationChip = memo(CitationChipInner);
