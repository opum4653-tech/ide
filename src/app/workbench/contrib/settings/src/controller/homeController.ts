/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { getMode, type HomeModeId } from "@app/ui-shared";
import { usePendingExpertStore } from "@app/ui-state/pending-expert-store";
import { HOME_DRAFT_KEY, useSessionsStore } from "@/stores/sessionsStore";
import { useExternalHandoffs, type HomeInteractionMode } from "./homeSuggestions";
import type { DetectedExternalHandoff } from "@app/ui-contract/pi-client";

export function useHomePageController(
  onSelectMode?: (modeId: HomeModeId) => void,
  cwd?: string,
  draftKeyProp?: string,
) {
  const effectiveDraftKey = draftKeyProp || HOME_DRAFT_KEY;
  const [modeId, setModeId] = useState<HomeModeId>("working");
  const [interactionMode, setInteractionMode] = useState<HomeInteractionMode>("chat");
  const [externalText, setExternalText] = useState("");
  const [externalTextNonce, setExternalTextNonce] = useState(0);
  const [selectedHandoff, setSelectedHandoff] = useState<DetectedExternalHandoff | null>(null);
  const homeDraft = useSessionsStore((s) => s.drafts[effectiveDraftKey] ?? "");
  const setDraft = useSessionsStore((s) => s.setDraft);
  const pendingExpert = usePendingExpertStore((s) => s.expert);
  const pendingHandledRef = useRef<string | null>(null);
  const { handoffs, refresh: refreshHandoffs } = useExternalHandoffs(cwd);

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
      setDraft(effectiveDraftKey, text);
    },
    [effectiveDraftKey, setDraft],
  );

  return {
    mode,
    interactionMode,
    setInteractionMode,
    handoffs,
    refreshHandoffs,
    selectedHandoff,
    setSelectedHandoff,
    fillComposer,
    homeDraft,
    draftKey: effectiveDraftKey,
    externalText,
    externalTextNonce,
    pendingExpert,
    handleModeSelect,
    handleDraftChange,
  };
}
