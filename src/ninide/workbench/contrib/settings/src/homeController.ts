/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { getMode, type HomeModeId } from "@ninide/ui-shared";
import { usePendingExpertStore } from "@ninide/ui-state/pending-expert-store";
import { HOME_DRAFT_KEY, useSessionsStore } from "@/stores/sessionsStore";

export function useHomePageController(onSelectMode?: (modeId: HomeModeId) => void) {
  const [modeId, setModeId] = useState<HomeModeId>("working");
  const [externalText, setExternalText] = useState("");
  const [externalTextNonce, setExternalTextNonce] = useState(0);
  const homeDraft = useSessionsStore((s) => s.drafts[HOME_DRAFT_KEY] ?? "");
  const setDraft = useSessionsStore((s) => s.setDraft);
  const pendingExpert = usePendingExpertStore((s) => s.expert);
  const pendingHandledRef = useRef<string | null>(null);

  const fillComposer = useCallback((text: string) => {
    setExternalText(text);
    setExternalTextNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!pendingExpert || pendingHandledRef.current === pendingExpert.expertId) return;
    pendingHandledRef.current = pendingExpert.expertId;
    if (pendingExpert.quickPrompt) fillComposer(pendingExpert.quickPrompt);
  }, [pendingExpert, fillComposer]);

  const mode = getMode(modeId);

  const handleModeSelect = useCallback(
    (id: string) => {
      const nextMode = id as HomeModeId;
      setModeId(nextMode);
      onSelectMode?.(nextMode);
    },
    [onSelectMode],
  );

  const handleDraftChange = useCallback(
    (text: string) => {
      setDraft(HOME_DRAFT_KEY, text);
    },
    [setDraft],
  );

  return {
    mode,
    homeDraft,
    draftKey: HOME_DRAFT_KEY,
    externalText,
    externalTextNonce,
    pendingExpert,
    handleModeSelect,
    handleDraftChange,
  };
}
