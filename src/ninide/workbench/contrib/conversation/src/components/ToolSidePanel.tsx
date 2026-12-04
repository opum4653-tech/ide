/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { Skeleton } from "@ninide/ui-primitives";
import { localize } from "@ninide/nls";
import type { ToolCallView } from "@ninide/ui-state/session-store";
import type { SessionArtifact } from "@/lib/agent/sessionArtifacts";
import { ArtifactHistory } from "../chatview/components/ArtifactHistory";
import { GitDiffView, GitSection } from "../chatview/components/GitPanel";
import { useGitStatus, type UseGitStatusResult, type GitStatusState } from "../chatview/controller/useGitStatus";
import type { FileChange } from "@/lib/files/fileChanges";
import { aggregateFileChanges } from "@/lib/files/fileChanges";
import type { ChatMessage } from "@ninide/ui-state/session-store";
import {
  useUnifiedTabs,
  type WorkspaceView,
} from "@/lib/ui/useUnifiedTabs";
import { ToolCallDetailBody } from "./ToolCallCard";
import { openLocalPath } from "@/lib/markdown/markdownHost";
import { listDir } from "@ninide/ui-contract/pi-client";
import { invoke } from "@ninide/platform/electron-api";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import { ConversationToolSide } from "./conversationSlots";
import { IS_MACOS } from "@ninide/platform/platform";
import { ViewSelector, defaultViews } from "@ninide/ui-workbench";
import { ArtifactTabsBar } from "@ninide/ui-workbench";
import { FileTreeView } from "@ninide/ui-workbench";
import type { FileTreeViewProps } from "@ninide/ui-workbench";
import {
  NAV_DEFAULT_WIDTH,
  PANEL_DEFAULT_WIDTH,
  clampNavWidth,
  clampPanelWidth,
  resolvePanelLayout,
  resolvePanelMode,
} from "../controller/toolSidePanelLayout";
import { useViewportWidth } from "../controller/useViewportWidth";
import { useT } from "@ninide/ui-locale/client";
import { openPathInCanvas } from "../canvas/controller/openPath";
import {
  WbPinIcon,
  WbUnpinIcon,
  MaximizeIcon,
  RestoreIcon,
  CloseIcon,
  ChevronLeftIcon,
} from "@ninide/ui-primitives/icons";

export type ToolSidePanelMode =
  | "tool"
  | "artifacts"
  | "preview"
  | "fileTree"
  | "browser"
  | "changes"
  | "plan"
  | "tasks"

const WIDTH_KEY = "tool-side-panel-width";
const NAV_WIDTH_KEY = "tool-side-panel-nav-width";
const DEFAULT_WIDTH = PANEL_DEFAULT_WIDTH;
const DEFAULT_NAV_WIDTH = NAV_DEFAULT_WIDTH;

interface ToolSidePanelProps {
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
    else if (mode === "preview") setView("fileTree");  
    else if (mode === "fileTree") setView("fileTree");
    else if (mode === "browser") setView("preview");
    else if (mode === "changes") setView("changes");
     
  }, [mode]);

  const [selectedArtifactId, setSelectedArtifactId] = useState<string | undefined>();

  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedFilePath, setSelectedFilePath] = useState<string | undefined>();
  const [browserUrl, setBrowserUrl] = useState<string | undefined>();

  const changes = useMemo<FileChange[]>(
    () => (messages ? aggregateFileChanges(messages).files : []),
    [messages],
  );

  const gitStatus = useGitStatus(cwd, open && Boolean(cwd));
  const hasChanges =
    changes.length > 0 || (gitStatus.status?.entries.length ?? 0) > 0;

  const handleViewChange = useCallback((v: WorkspaceView) => {
    setView(v);
    setNarrowList(false);
  }, []);

  const handleArtifactSelect = useCallback(
    (id?: string) => {
      setSelectedArtifactId(id);
      if (id) setNarrowList(false);

    },
    [],
  );

  const handleFileSelect = useCallback(
    (path?: string) => {
      setSelectedFilePath(path);
      if (path) {
        setNarrowList(false);
         
        onSelectArtifact({
          id: path,
          path,
          kind: "file",
          title: basename(path),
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
  const [navWidth, setNavWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem(NAV_WIDTH_KEY));
    return saved > 0 ? saved : DEFAULT_NAV_WIDTH;
  });
  const [maximized, setMaximized] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
   
  const [narrowList, setNarrowList] = useState(false);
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
  useEffect(() => {
    localStorage.setItem(NAV_WIDTH_KEY, String(navWidth));
  }, [navWidth]);

  const layout = resolvePanelLayout({
    desiredWidth: width,
    desiredNavWidth: navWidth,
    viewportWidth,
    containerWidth,
    userCollapsed: navCollapsed,
    pinned,
  });
  const listDetailView =
    view === "fileTree" || view === "artifacts" || view === "changes";
  const hasSelection = Boolean(
    selectedFilePath ?? previewPath ?? selectedArtifactId,
  );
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
    document.documentElement.style.setProperty(
      "--ob-work-panel-width",
      `${px}px`,
    );
    return () => {
      document.documentElement.style.removeProperty("--ob-work-panel-width");
    };
  }, [open, maximized, layout.width, viewportWidth]);

  if (!open) return null;

  const views = defaultViews({ hasChanges });
   
  const showToolDetail = mode === "tool";

  return (
    <aside
      ref={panelRef}
      className={
        "tool-side-panel" +
        (maximized ? " tool-side-panel--maximized" : "")
      }
      data-panel-layout={layoutMode}
      data-panel-narrow={layout.narrow ? "true" : undefined}
      style={maximized ? undefined : { width: `${layout.width}px` }}
      aria-label="Workspace Panel"
    >
      {null}
      {!maximized && (
        <div
          className="tool-side-panel__edge-sash"
          onPointerDown={(e) =>
            startResizeEdge(e, width, setWidth, viewportWidth, containerWidth)
          }
        />
      )}
      {null}
      {showNavColumn && (
      <div
        className={
          "tool-side-panel__nav" +
          (navFullWidth
            ? " tool-side-panel__nav--full"
            : layout.navCollapsed
              ? " tool-side-panel__nav--collapsed"
              : "")
        }
        style={
          navFullWidth || layout.navCollapsed
            ? undefined
            : { width: `${layout.navWidth}px` }
        }
      >
        {null}
        <div
          className="tool-side-panel__nav-header"
          {...(IS_MACOS ? { "data-ninide-drag": true } : {})}
        >
          <ViewSelector view={view} views={views} onChange={handleViewChange} />
          <button
            type="button"
            className="tool-side-panel__icon-btn"
            onClick={() => setPinned((p) => !p)}
            title={pinned ? "Unpin Column" : "Pin Column"}
            aria-label={pinned ? "Unpin Column" : "Pin Column"}
            aria-pressed={pinned}
          >
            {pinned ? <WbUnpinIcon size="sm" /> : <WbPinIcon size="sm" />}
          </button>
          {!pinned && !layout.narrow && (
            <button
              type="button"
              className="tool-side-panel__icon-btn"
              onClick={() => setNavCollapsed((v) => !v)}
              title={navCollapsed ? "Expand Navigation" : "Collapse Navigation"}
              aria-label={navCollapsed ? "Expand Navigation" : "Collapse Navigation"}
            >
              <ChevronLeftIcon
                size="sm"
                className={navCollapsed ? "tool-side-panel__icon--flip" : ""}
              />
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
      )}

      {null}
      {showMainColumn && !navFullWidth && !layout.navCollapsed && (
        <div
          className="tool-side-panel__sash"
          onPointerDown={(e) => startResizeNav(e, navWidth, setNavWidth, layout.width)}
        />
      )}

      {null}
      {showMainColumn && (
      <div className="tool-side-panel__main">
        {null}
        <header
          className="tool-side-panel__header"
          {...(IS_MACOS ? { "data-ninide-drag": true } : {})}
        >
          {null}
          {layout.narrow && (
            <button
              type="button"
              className="tool-side-panel__icon-btn"
              onClick={() => setNarrowList(true)}
              title="Back to list"
              aria-label="Back to list"
              data-testid="tool-side-panel-back"
            >
              <ChevronLeftIcon size="sm" />
            </button>
          )}
          <div
            className="tool-side-panel__tabs"
            {...(IS_MACOS ? { "data-ninide-drag": true } : {})}
          >
            {mode === "plan" ? (
              <span className="tool-side-panel__single-tab">Plan</span>
            ) : mode === "tasks" ? (
              <span className="tool-side-panel__single-tab">Tasks</span>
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
              {maximized ? <RestoreIcon size="sm" /> : <MaximizeIcon size="sm" />}
            </button>
            <button
              type="button"
              className="tool-side-panel__icon-btn"
              onClick={onClose}
              aria-label="Close panel"
              title="Close"
            >
              <CloseIcon size="sm" />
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
                onOpenPath={(path) => {
                  onSelectArtifact({
                    id: path,
                    path,
                    kind: toolCall.kind,
                    title: toolCall.title,
                    toolCallId: toolCall.toolCallId,
                    status: toolCall.status,
                  });
                }}
              />
            ) : (
              <p className="tool-side-panel__empty">Click a tool execution row in the conversation to inspect details.</p>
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
              onOpenOs={(path) => {
                void openLocalPath(path, { cwd, type: "file", onToast });
              }}
              onToast={onToast}
            />
          )}
          {null}
          <ConversationToolSide
            view={view}
            sessionId={sessionId}
            cwd={cwd}
            open={open}
          />
        </div>
      </div>
      )}
    </aside>
  );
}

function NavContent({
  view,
  artifacts,
  changes,
  gitStatus,
  cwd,
  sessionId,
  selectedArtifactId,
  selectedFilePath,
  onArtifactSelect,
  onFileSelect,
  onToast,
  onFileRestored,
}: {
  view: WorkspaceView;
  artifacts: SessionArtifact[];
  changes: FileChange[];
  gitStatus: UseGitStatusResult;
  cwd?: string;
  sessionId?: string;
  selectedArtifactId?: string;
  selectedFilePath?: string;
  onArtifactSelect: (id?: string) => void;
  onFileSelect: (path?: string) => void;
  onToast?: (msg: string) => void;
   
  onFileRestored?: () => void;
}) {

  const treeSlot = useSlotComponents("files.tree");
  const SlotTree = (treeSlot[0] as ComponentType<FileTreeViewProps> | undefined) ?? null;
  const slotLoadDir = useCallback(
    (dirPath: string) => listDir(dirPath),
    [],
  );
  const slotReveal = useCallback(
    (path: string) => {
      void invoke("shellfs:reveal", { path, cwd: cwd ?? null }).catch(
        (e: unknown) => {
          onToast?.(`Could not reveal this item in File Explorer: ${String(e).replace(/^Error:\s*/, "")}`);
        },
      );
    },
    [cwd, onToast],
  );
  const sessionSectionLabel = useT("git.sessionSection");

  if (view === "artifacts") {

    return (
      <ArtifactsNavList
        artifacts={artifacts}
        selectedId={selectedArtifactId}
        onSelect={(a) => onArtifactSelect(a.id)}
      />
    );
  }
  if (view === "changes") {
    return (
      <>
        {null}
        <GitSection
          cwd={cwd}
          selectedPath={selectedArtifactId}
          onSelect={(path) => onArtifactSelect(path)}
          onToast={onToast}
          status={gitStatus.status}
          loading={gitStatus.loading}
          error={gitStatus.error}
          onReload={gitStatus.reload}
        />
        <div className="git-panel__group">
          <header className="git-panel__group-head">
            <span>{sessionSectionLabel}</span>
          </header>
          <ChangesNavList
            changes={changes}
            selectedPath={selectedArtifactId}
            onSelect={(path) => onArtifactSelect(path)}
          />
        </div>
      </>
    );
  }
  if (view === "fileTree") {
    const Tree = SlotTree ?? FileTreeView;
    return (
      <Tree
        rootPath={cwd}
        selectedPath={selectedFilePath}
        onFileSelect={(p) => onFileSelect(p)}
        onToast={onToast}
        loadDir={slotLoadDir}
        onReveal={slotReveal}
      />
    );
  }
   
  return (
    <div className="tool-side-panel__empty">
      {localize("conversation.sidePanel.enterUrlHint", "Enter a URL to preview it on the right.")}
    </div>
  );
}

function ArtifactsNavList({
  artifacts,
  selectedId,
  onSelect,
}: {
  artifacts: SessionArtifact[];
  selectedId?: string;
  onSelect: (a: SessionArtifact) => void;
}) {
  if (artifacts.length === 0) {
    return (
      <p className="tool-side-panel__empty">
        No artifacts in this conversation yet. Files created or modified by tools will appear here.
      </p>
    );
  }
  return (
    <ul className="artifacts-list">
      {artifacts.map((a) => (
        <li key={a.id} className="artifacts-list__item">
          <button
            type="button"
            className={
              "artifacts-list__main" +
              (a.id === selectedId ? " artifacts-list__main--active" : "")
            }
            onClick={() => onSelect(a)}
            title={a.path}
          >
            <span className="artifacts-list__name">{basename(a.path)}</span>
            <span className="artifacts-list__path">{a.path}</span>
            <span className="artifacts-list__meta">
              {a.kind}
              {a.status === "failed" ? " · Failed" : ""}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ChangesNavList({
  changes,
  selectedPath,
  onSelect,
}: {
  changes: FileChange[];
  selectedPath?: string;
  onSelect: (path: string) => void;
}) {
  if (changes.length === 0) {
    return <p className="tool-side-panel__empty">No file changes in this conversation.</p>;
  }
  return (
    <ul className="artifacts-list">
      {changes.map((f) => (
        <li key={f.path} className="artifacts-list__item">
          <button
            type="button"
            className={
              "artifacts-list__main" +
              (f.path === selectedPath ? " artifacts-list__main--active" : "")
            }
            onClick={() => onSelect(f.path)}
            title={f.path}
          >
            <span className="artifacts-list__name">{f.name}</span>
            <span className="artifacts-list__path">{f.path}</span>
            <span className="artifacts-list__meta">
              +{f.added} / -{f.removed}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function MainContent({
  view,
  artifacts,
  gitStatus,
  cwd,
  sessionId,
  previewPath,
  selectedArtifactId,
  selectedFilePath,
  browserUrl,
  refreshKey,
  onArtifactSelect,
  onBrowserUrlChange,
  onOpenOs,
  onToast,
  onFileRestored,
}: {
  view: WorkspaceView;
  artifacts: SessionArtifact[];
  gitStatus: GitStatusState | null;
  cwd?: string;
  sessionId?: string;
  previewPath?: string | null;
  selectedArtifactId?: string;
  selectedFilePath?: string;
  browserUrl?: string;
  refreshKey: number;
  onArtifactSelect: (a: SessionArtifact) => void;
  onBrowserUrlChange: (url?: string) => void;
  onOpenOs: (path: string) => void;
  onToast?: (msg: string) => void;
   
  onFileRestored?: () => void;
}) {
  if (view === "preview") {
    void onBrowserUrlChange;
    return (
      <div className="tool-side-panel__empty">
        <p>Live Chromium Browser now opens inside the Right Sidebar Browser panel.</p>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          onClick={() => window.dispatchEvent(new CustomEvent("ninide:open-right-tool", { detail: { tool: "browser", url: browserUrl } }))}
        >
          Open Built-in Browser
        </button>
      </div>
    );
  }
  if (view === "fileTree") {
    const path = selectedFilePath ?? previewPath ?? null;
    if (!path) {
      return <p className="tool-side-panel__empty">Select a file to view its contents.</p>;
    }
    return (
      <FilePreview path={path} cwd={cwd} onToast={onToast} onOpenOs={() => onOpenOs(path)} />
    );
  }
  if (view === "changes") {
    const path = selectedArtifactId;
    if (!path) {
      return <p className="tool-side-panel__empty">Select a file on the left to view diff.</p>;
    }
    return (
      <ChangedFileView
        path={path}
        cwd={cwd}
        gitStatus={gitStatus}
        onToast={onToast}
        onOpenOs={() => onOpenOs(path)}
      />
    );
  }
   
  if (view === "artifacts") {
    const id = selectedArtifactId;
    if (!id) {
      return (
        <p className="tool-side-panel__empty">Select an artifact on the left to view content.</p>
      );
    }
    const a = artifacts.find((x) => x.id === id);
    const path = a?.path ?? previewPath ?? null;
    if (!path) return <p className="tool-side-panel__empty">No file path</p>;
    return (
      <div className="tool-side-panel__preview-wrap">
      {null}
      <ArtifactHistory sessionId={sessionId} path={path} onToast={onToast} onRestored={onFileRestored} />
        {a && (
          <button
            type="button"
            className="tool-side-panel__link"
            onClick={() => onArtifactSelect(a)}
            title="View tool calls that produced this file"
          >
            View Linked Tools
          </button>
        )}
        <FilePreview key={refreshKey} path={path} cwd={cwd} onToast={onToast} onOpenOs={() => onOpenOs(path)} />
      </div>
    );
  }
  return null;
}

function ChangedFileView({
  path,
  cwd,
  gitStatus,
  onToast,
  onOpenOs,
}: {
  path: string;
  cwd?: string;
  gitStatus: GitStatusState | null;
  onToast?: (msg: string) => void;
  onOpenOs: () => void;
}) {
  const t = useT("git.loading");
  const status = gitStatus;

  const looksAbsolute = path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
  if (cwd && !status && !looksAbsolute) {
    return <p className="tool-side-panel__empty">{t}</p>;
  }
   
  const isGitChange = Boolean(
    status?.isRepo && status.entries.some((e) => e.path === path),
  );
  if (!isGitChange) {
    return <FilePreview path={path} cwd={cwd} onToast={onToast} onOpenOs={onOpenOs} />;
  }
  return <GitDiffView path={path} cwd={cwd} onToast={onToast} />;
}

function FilePreview({
  path,
  cwd,
  onToast,
  onOpenOs,
}: {
  path: string;
  cwd?: string;
  onToast?: (msg: string) => void;
  onOpenOs: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const editorComponents = useSlotComponents("editor.body");
  const EditorBody = editorComponents[0] as
    | ComponentType<{
        value?: string;
        format?: string;
        editable?: boolean;
        placeholder?: string;
        onChange?: (next: string) => void;
      }>
    | undefined;
  const isMarkdown = /\.(md|markdown|mdx)$/i.test(path);
  const canEdit = isMarkdown && EditorBody != null && text != null;

  const openInCanvasLabel = useT("conversation.canvas.openInCanvas");
  const openInCanvas = useCallback(() => openPathInCanvas(path, text), [path, text]);

  const beginEdit = useCallback(() => {
    setDraft(text ?? "");
    setEditing(true);
  }, [text]);

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setDraft("");
  }, []);

  const saveEdit = useCallback(async () => {
    if (saving) return;
    setSaving(true);
    try {
      await invoke("shellfs:write-text", {
        path,
        content: draft,
        workspaceRoot: cwd ?? null,
      });
      setText(draft);
      setEditing(false);
      onToast?.("Saved");
    } catch (e) {
      onToast?.(`Save failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setSaving(false);
    }
  }, [cwd, draft, onToast, path, saving]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErr(null);
    setText(null);
    (async () => {
      try {
        const content = await invoke<string>("shellfs:read-text", {
          path,
          cwd: cwd ?? null,
          maxBytes: 256 * 1024,
        });
        if (!cancelled) {
          setText(content);
          setLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setErr(String(e).replace(/^Error:\s*/, ""));
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path, cwd]);

  return (
    <div className="file-preview">
      <div className="file-preview__bar">
        <span className="file-preview__path" title={path}>
          {path}
        </span>
        {canEdit && !editing && (
          <button
            type="button"
            className="file-preview__open"
            onClick={beginEdit}
            aria-label="Edit"
          >
            Edit
          </button>
        )}
        {editing && (
          <>
            <button
              type="button"
              className="file-preview__open"
              onClick={saveEdit}
              disabled={saving}
              aria-label="Save"
            >
              {saving ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className="file-preview__open"
              onClick={cancelEdit}
              aria-label={localize("conversation.sidePanel.cancelEditing", "Cancel editing")}
            >
              {localize("common.cancel", "Cancel")}
            </button>
          </>
        )}
        <button
          type="button"
          className="file-preview__open"
          data-testid="file-preview-open-canvas"
          onClick={openInCanvas}
          aria-label={openInCanvasLabel}
        >
          {openInCanvasLabel}
        </button>
        <button type="button" className="file-preview__open" onClick={onOpenOs}>
          Open Externally
        </button>
      </div>
      {loading && (
        <div className="tool-side-panel__empty" aria-busy="true">
          <Skeleton count={4} height={28} />
        </div>
      )}
      {err && (
        <div className="file-preview__err">
          <p>Unable to preview in panel: {err}</p>
          <button
            type="button"
            className="file-preview__open"
            onClick={() => {
              onOpenOs();
              onToast?.("Attempted to open the file in the default app.");
            }}
          >
            Open in Default App
          </button>
        </div>
      )}
      {text != null && editing && EditorBody ? (
        <div className="file-preview__editor" data-testid="file-preview-editor">
          <EditorBody
            value={draft}
            format="markdown"
            editable
            placeholder="Type / for commands"
            onChange={setDraft}
          />
        </div>
      ) : (
        text != null && <pre className="file-preview__body">{text}</pre>
      )}
    </div>
  );
}

function basename(p: string): string {
  const norm = p.replace(/\\/g, "/");
  const i = norm.lastIndexOf("/");
  return i >= 0 ? norm.slice(i + 1) : norm;
}

function startResizeNav(
  e: React.PointerEvent<HTMLDivElement>,
  currentWidth: number,
  setWidth: (w: number) => void,
  panelWidth: number,
) {
  e.preventDefault();
  const startX = e.clientX;
  const pointerId = e.pointerId;
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const delta = ev.clientX - startX;
     
    setWidth(clampNavWidth(currentWidth + delta, panelWidth));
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
     
    const delta = ev.clientX - startX;
    setWidth(clampPanelWidth(currentWidth - delta, viewportWidth, containerWidth));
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

export const ToolSidePanel = memo(ToolSidePanelInner);
