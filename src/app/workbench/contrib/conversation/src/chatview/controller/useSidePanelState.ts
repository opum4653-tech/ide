/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState, type MutableRefObject } from "react";
import type { ChatMessage, ToolCallView } from "@app/ui-state/session-store";
import { useCanvasStore } from "@app/ui-state/canvas-store";
import { findToolCall, type SessionArtifact } from "@/lib/agent/sessionArtifacts";
import type { ToolSidePanelMode } from "../../components/ToolSidePanel";

export function useSidePanelState({
  sessionId,
  messages,
  messagesRef,
}: {
  sessionId: string | null;
  messages: ChatMessage[];
  messagesRef: MutableRefObject<ChatMessage[]>;
}) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<ToolSidePanelMode>("tool");
  const [activeTool, setActiveTool] = useState<ToolCallView | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);

  const canvasOpen = useCanvasStore((s) => s.open);
  const closeCanvas = useCanvasStore((s) => s.close);
  const openCanvasTab = useCanvasStore((s) => s.openTab);

  useEffect(() => {
    if (canvasOpen) setPanelOpen(false);
  }, [canvasOpen]);

  useEffect(() => {
    if (panelOpen) closeCanvas();
  }, [panelOpen, closeCanvas]);

  const handleToggleCanvas = useCallback(() => {
    if (useCanvasStore.getState().open) {
      useCanvasStore.getState().close();
      return;
    }
    const state = useCanvasStore.getState();
    const last = state.tabs[state.tabs.length - 1];
    if (last) {
      state.openTab(last);
      return;
    }
    openCanvasTab({
      canvasId: `canvas-${sessionId ?? "draft"}`,
      kind: "markdown",
      title: "New Canvas",
      content: "",
    });
  }, [openCanvasTab, sessionId]);

  useEffect(() => {
    if (!activeTool) return;
    const fresh = findToolCall(messages, activeTool.toolCallId);
    if (fresh && fresh !== activeTool) setActiveTool(fresh);
  }, [messages, activeTool]);

  useEffect(() => {
    setPanelOpen(false);
    setActiveTool(null);
    setPreviewPath(null);
  }, [sessionId]);

  useEffect(() => {
    const closePanel = () => setPanelOpen(false);
    window.addEventListener("app:close-tool-panel", closePanel);
    window.addEventListener("app:open-right-tool", closePanel);
    window.addEventListener("app:open-review-panel", closePanel);
    return () => {
      window.removeEventListener("app:close-tool-panel", closePanel);
      window.removeEventListener("app:open-right-tool", closePanel);
      window.removeEventListener("app:open-review-panel", closePanel);
    };
  }, []);

  const handleOpenTool = useCallback((tc: ToolCallView) => {
    setActiveTool(tc);
    setPreviewPath(null);
    setPanelMode("tool");
    setPanelOpen(true);
    window.dispatchEvent(new CustomEvent("app:open-tool-panel"));
  }, []);

  const handleSelectArtifact = useCallback((a: SessionArtifact) => {
    setPreviewPath(a.path);
    setPanelMode("preview");
    setPanelOpen(true);
    window.dispatchEvent(new CustomEvent("app:open-tool-panel"));
  }, []);

  const handleOpenArtifacts = useCallback(() => {
    setPanelMode("artifacts");
    setPanelOpen(true);
    window.dispatchEvent(new CustomEvent("app:open-tool-panel"));
  }, []);

  const findToolCallStable = useCallback(
    (id: string) => findToolCall(messagesRef.current, id),
    [messagesRef],
  );

  const handleClosePanel = useCallback(() => {
    setPanelOpen(false);
  }, []);

  return {
    panelOpen,
    setPanelOpen,
    panelMode,
    setPanelMode,
    activeTool,
    previewPath,
    setPreviewPath,
    canvasOpen,
    closeCanvas,
    handleToggleCanvas,
    handleOpenTool,
    handleSelectArtifact,
    handleOpenArtifacts,
    findToolCallStable,
    handleClosePanel,
  };
}
