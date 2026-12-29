/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { IS_MACOS } from "@app/platform/platform";
import type { ChatMessage, ToolCallView } from "@app/state/sessionStore";
import { ChevronLeft, Maximize2, Minimize2, Pin, PinOff, X } from "lucide-react";
import { ArtifactTabsBar, ViewSelector, defaultViews } from "@app/workbench";
import { WorkbenchWatermark } from "@app/primitives";
import type { SessionArtifact } from "@/lib/agent/sessionArtifacts";
import { aggregateFileChanges, type FileChange } from "@/lib/files/fileChanges";
import { useUnifiedTabs, type WorkspaceView } from "@/lib/ui/useUnifiedTabs";
import { openLocalPath } from "@/lib/markdown/markdownHost";
import { useGitStatus } from "../../chatview/controller/useGitStatus";
import {
  NAV_DEFAULT_WIDTH,
  PANEL_DEFAULT_WIDTH,
  clampPanelWidth,
  resolvePanelLayout,
  resolvePanelMode,
} from "../../controller/toolSidePanelLayout";
import { useViewportWidth } from "../../controller/useViewportWidth";
import { ConversationToolSide } from "../conversationSlots";
import { ToolCallDetailBody } from "../UnifiedChatCard";
import { MainContent } from "./content";
import { NavContent, baseName } from "./nav";

export type ToolSidePanelMode =
  | "tool"
  | "artifacts"
  | "preview"
  | "fileTree"
  | "browser"
  | "changes"
  | "plan"
  | "tasks";

const WIDTH_KEY = "tool-side-panel-width";
const DEFAULT_WIDTH = PANEL_DEFAULT_WIDTH;

export interface ToolSidePanelProps {
  open: boolean;
  mode: ToolSidePanelMode;
  toolCall?: ToolCallView | null;
  artifacts: SessionArtifact[];
  previewPath?: string | null;
  cwd?: string;
  messages?: ChatMessage[];
  sessionId?: string;
  onToast?: (msg: string) => void;
  onClose: () => void;
  onSelectTool: (tc: ToolCallView) => void;
  onSelectArtifact: (a: SessionArtifact) => void;
  onOpenArtifacts: () => void;
  findToolCall?: (id: string) => ToolCallView | undefined;
  planContent?: ReactNode;
  tasksContent?: ReactNode;
}

function startResizeEdge(
  e: React.PointerEvent<HTMLDivElement>,
  currentWidth: number,
  setWidth: (w: number) => void,
  viewportWidth: number,
  containerWidth: number,
) {
  e.preventDefault();
  const startX = e.clientX;
  const pointerId = e.pointerId;
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    setWidth(clampPanelWidth(currentWidth - (ev.clientX - startX), viewportWidth, containerWidth));
  };
  const onEnd = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onEnd);
    window.removeEventListener("pointercancel", onEnd);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onEnd);
  window.addEventListener("pointercancel", onEnd);
}

function ToolSidePanelInner({
  open,
  mode,
  toolCall,
  artifacts,
  previewPath,
  cwd,
  messages,
  sessionId,
  onToast,
  onClose,
  onSelectTool,
  onSelectArtifact,
  findToolCall,
  planContent,
  tasksContent,
}: ToolSidePanelProps) {
  const [view, setView] = useState<WorkspaceView>("artifacts");
  useEffect(() => {
    if (mode === "artifacts") setView("artifacts");
    else if (mode === "preview" || mode === "fileTree") setView("fileTree");
    else if (mode === "browser") setView("preview");
    else if (mode === "changes") setView("changes");
  }, [mode]);

  const [selectedArtifactId, setSelectedArtifactId] = useState<string | undefined>();
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedFilePath, setSelectedFilePath] = useState<string | undefined>();
  const [browserUrl, setBrowserUrl] = useState<string | undefined>();
  const changes = useMemo<FileChange[]>(() => (messages ? aggregateFileChanges(messages).files : []), [messages]);
  const gitStatus = useGitStatus(cwd, open && Boolean(cwd));
  const hasChanges = changes.length > 0 || (gitStatus.status?.entries.length ?? 0) > 0;

  const [narrowList, setNarrowList] = useState(false);
  const handleViewChange = useCallback((v: WorkspaceView) => {
    setView(v);
    setNarrowList(false);
  }, []);
  const handleArtifactSelect = useCallback((id?: string) => {
    setSelectedArtifactId(id);
    if (id) setNarrowList(false);
  }, []);
  const handleFileSelect = useCallback(
    (path?: string) => {
      setSelectedFilePath(path);
      if (path) {
        setNarrowList(false);
        onSelectArtifact({
          id: path,
          path,
          kind: "file",
          title: baseName(path),
          toolCallId: "",
          status: "completed",
        });
      }
    },
    [onSelectArtifact],
  );

  const tabsApi = useUnifiedTabs({
    resetKey: sessionId,
    enabled: open,
    currentView: view,
    selectedArtifactId,
    selectedFilePath,
    browserUrl,
    artifacts,
    changes,
    onViewChange: handleViewChange,
    onArtifactSelect: handleArtifactSelect,
    onFileSelect: handleFileSelect,
    onBrowserUrlChange: setBrowserUrl,
  });

  const [width, setWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    return saved > 0 ? saved : DEFAULT_WIDTH;
  });
  const [maximized, setMaximized] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const viewportWidth = useViewportWidth();
  const panelRef = useRef<HTMLElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    if (!open) return;
    const parent = panelRef.current?.parentElement;
    if (!parent) return;
    const apply = () => setContainerWidth(parent.clientWidth);
    apply();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(apply);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [open]);

  useEffect(() => {
    setSelectedArtifactId(undefined);
    setSelectedFilePath(undefined);
    setBrowserUrl(undefined);
    setNarrowList(false);
  }, [sessionId]);

  useEffect(() => {
    localStorage.setItem(WIDTH_KEY, String(width));
  }, [width]);

  const layout = resolvePanelLayout({
    desiredWidth: width,
    desiredNavWidth: NAV_DEFAULT_WIDTH,
    viewportWidth,
    containerWidth,
    userCollapsed: navCollapsed,
    pinned,
  });
  const listDetailView =
    mode !== "tool" &&
    mode !== "plan" &&
    mode !== "tasks" &&
    (view === "fileTree" || view === "artifacts" || view === "changes");
  const hasSelection = Boolean(selectedFilePath ?? previewPath ?? selectedArtifactId);
  const layoutMode = resolvePanelMode({
    narrow: layout.narrow,
    listDetailView,
    hasSelection,
    forceList: narrowList,
  });
  const showNavColumn = layoutMode !== "main";
  const showMainColumn = layoutMode !== "nav";
  const navFullWidth = layoutMode === "nav";

  useEffect(() => {
    if (!open) return;
    const px = maximized ? viewportWidth : layout.width;
    document.documentElement.style.setProperty("--ob-work-panel-width", `${px}px`);
    return () => {
      document.documentElement.style.removeProperty("--ob-work-panel-width");
    };
  }, [open, maximized, layout.width, viewportWidth]);

  if (!open) return null;

  const views = defaultViews({ hasChanges });
  const showToolDetail = mode === "tool";

  const navColumnNode = (
    <div
      className={
        "tool-side-panel__nav" +
        (navFullWidth
          ? " tool-side-panel__nav--full"
          : layout.navCollapsed
            ? " tool-side-panel__nav--collapsed"
            : "")
      }
      style={navFullWidth || layout.navCollapsed ? undefined : { width: "100%", height: "100%" }}
    >
      <div className="tool-side-panel__nav-header" {...(IS_MACOS ? { "data-app-drag": true } : {})}>
        <ViewSelector view={view} views={views} onChange={handleViewChange} />
        <button
          type="button"
          className="tool-side-panel__icon-btn"
          onClick={() => setPinned((p) => !p)}
          title={pinned ? "Unpin Column" : "Pin Column"}
          aria-label={pinned ? "Unpin Column" : "Pin Column"}
          aria-pressed={pinned}
        >
          {pinned ? <PinOff size={14} aria-hidden="true" /> : <Pin size={14} aria-hidden="true" />}
        </button>
        {!pinned && !layout.narrow && (
          <button
            type="button"
            className="tool-side-panel__icon-btn"
            onClick={() => setNavCollapsed((v) => !v)}
            title={navCollapsed ? "Expand Navigation" : "Collapse Navigation"}
            aria-label={navCollapsed ? "Expand Navigation" : "Collapse Navigation"}
          >
            <ChevronLeft size={14} aria-hidden="true" className={navCollapsed ? "tool-side-panel__icon--flip" : ""} />
          </button>
        )}
      </div>
      <div className="tool-side-panel__nav-body">
        <NavContent
          view={view}
          artifacts={artifacts}
          changes={changes}
          gitStatus={gitStatus}
          cwd={cwd}
          sessionId={sessionId}
          selectedArtifactId={selectedArtifactId}
          selectedFilePath={selectedFilePath}
          onArtifactSelect={handleArtifactSelect}
          onFileSelect={handleFileSelect}
          onToast={onToast}
          onFileRestored={() => setRefreshKey((k) => k + 1)}
        />
      </div>
    </div>
  );

  const mainColumnNode = (
    <div className="tool-side-panel__main">
      <header className="tool-side-panel__header" {...(IS_MACOS ? { "data-app-drag": true } : {})}>
        {layout.narrow && (
          <button
            type="button"
            className="tool-side-panel__icon-btn"
            onClick={() => setNarrowList(true)}
            title="Back to list"
            aria-label="Back to list"
            data-testid="tool-side-panel-back"
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
        )}
        <div className="tool-side-panel__tabs" {...(IS_MACOS ? { "data-app-drag": true } : {})}>
          {mode === "plan" ? (
            <span className="tool-side-panel__single-tab">Plan</span>
          ) : mode === "tasks" ? (
            <span className="tool-side-panel__single-tab">Tasks</span>
          ) : mode === "tool" ? (
            <span className="tool-side-panel__single-tab">
              {toolCall?.title || toolCall?.kind || "Tool Detail"}
            </span>
          ) : (
            <ArtifactTabsBar
              tabs={tabsApi.tabs}
              activeTabId={tabsApi.activeTabId}
              onSelect={tabsApi.setActiveTab}
              onClose={tabsApi.closeTab}
              onReorder={tabsApi.reorderTabs}
            />
          )}
        </div>
        <div className="tool-side-panel__actions">
          <button
            type="button"
            className="tool-side-panel__icon-btn"
            onClick={() => setMaximized((m) => !m)}
            title={maximized ? "Restore" : "Maximize"}
            aria-label={maximized ? "Restore" : "Maximize"}
          >
            {maximized ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="tool-side-panel__icon-btn"
            onClick={onClose}
            aria-label="Close panel"
            title="Close"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="tool-side-panel__body">
        {mode === "plan" ? (
          planContent
        ) : mode === "tasks" ? (
          tasksContent
        ) : showToolDetail ? (
          toolCall ? (
            <ToolCallDetailBody
              tc={toolCall}
              onOpenPath={(p) => {
                onSelectArtifact({
                  id: p,
                  path: p,
                  kind: toolCall.kind,
                  title: toolCall.title,
                  toolCallId: toolCall.toolCallId,
                  status: toolCall.status,
                });
              }}
            />
          ) : (
            <WorkbenchWatermark
              surface="panel"
              compact
              subtitle="Click a tool execution row in the conversation to inspect details."
            />
          )
        ) : (
          <MainContent
            view={view}
            artifacts={artifacts}
            gitStatus={gitStatus.status}
            cwd={cwd}
            sessionId={sessionId}
            previewPath={previewPath}
            selectedArtifactId={selectedArtifactId}
            selectedFilePath={selectedFilePath}
            browserUrl={browserUrl}
            onArtifactSelect={(a) => {
              const tc = findToolCall?.(a.toolCallId);
              if (tc) onSelectTool(tc);
              onSelectArtifact(a);
              handleArtifactSelect(a.id);
            }}
            onBrowserUrlChange={setBrowserUrl}
            onFileRestored={() => setRefreshKey((k) => k + 1)}
            refreshKey={refreshKey}
            onOpenOs={(p) => {
              void openLocalPath(p, { cwd, type: "file", onToast });
            }}
            onToast={onToast}
          />
        )}
        <ConversationToolSide view={view} sessionId={sessionId} cwd={cwd} open={open} />
      </div>
    </div>
  );

  const useSplitGroup = showNavColumn && showMainColumn && !navFullWidth && !layout.navCollapsed;

  return (
    <aside
      ref={panelRef}
      className={"tool-side-panel" + (maximized ? " tool-side-panel--maximized" : "")}
      data-panel-layout={layoutMode}
      data-panel-narrow={layout.narrow ? "true" : undefined}
      style={maximized ? undefined : { width: `${layout.width}px` }}
      aria-label="Workspace Panel"
    >
      {!maximized && (
        <div
          className="tool-side-panel__edge-sash"
          onPointerDown={(e) => startResizeEdge(e, width, setWidth, viewportWidth, containerWidth)}
        />
      )}
      {useSplitGroup ? (
        <Group orientation="horizontal" id="tool-side-panel-split" className="tool-side-panel__split">
          <Panel defaultSize="32%" minSize="18%" maxSize="55%">
            {navColumnNode}
          </Panel>
          <Separator className="tool-side-panel__sash" />
          <Panel minSize="40%">
            {mainColumnNode}
          </Panel>
        </Group>
      ) : (
        <>
          {showNavColumn && navColumnNode}
          {showMainColumn && mainColumnNode}
        </>
      )}
    </aside>
  );
}

export const ToolSidePanel = memo(ToolSidePanelInner);
