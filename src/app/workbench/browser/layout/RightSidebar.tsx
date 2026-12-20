/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  ArrowLeft,
  CheckSquare,
  ChevronRight,
  Code2,
  FileDiff,
  FolderTree,
  Globe,
  ListTodo,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { listenSafe } from "@app/platform/electron-api";
import { Resizable } from "@app/ui-primitives";
import { BrowserPreview, FileTreeView } from "@app/ui-workbench";
import type { WorkspaceInfo } from "@app/ui-contract/pi-client";
import {
  getRightToolLabel,
  RIGHT_TOOL_LIST,
  type RightToolTab,
} from "./rightSidebarController";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";
import { RightPlanPanel } from "./RightPlanPanel";
import { RightTasksPanel } from "./RightTasksPanel";
import { RightSymbolsPanel } from "./RightSymbolsPanel";
import { RightChangesPanel } from "./RightChangesPanel";

interface RightSidebarProps {
  visible?: boolean;
  open: boolean;
  showHomePane: boolean;
  onToggle(): void;
  cwd?: string;
  workspaces: WorkspaceInfo[];
  onSelectWorkspace(cwd: string): void;
}

const TOOL_ICONS: Record<RightToolTab, ReactNode> = {
  files: <FolderTree size={16} strokeWidth={1.75} />,
  symbols: <Code2 size={16} strokeWidth={1.75} />,
  plan: <ListTodo size={16} strokeWidth={1.75} />,
  tasks: <CheckSquare size={16} strokeWidth={1.75} />,
  changes: <FileDiff size={16} strokeWidth={1.75} />,
  browser: <Globe size={16} strokeWidth={1.75} />,
};

export function RightSidebar({
  open,
  showHomePane,
  onToggle,
  cwd,
  onSelectWorkspace,
}: RightSidebarProps) {
  const [browserUrl, setBrowserUrl] = useState("");
  const [activeTool, setActiveTool] = useState<RightToolTab | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const openRef = useRef(open);
  const onToggleRef = useRef(onToggle);
  openRef.current = open;
  onToggleRef.current = onToggle;
  const openFile = useWorkspaceTabsStore((s) => s.openFile);
  const activeTabId = useWorkspaceTabsStore((s) => s.activeTabId);
  const selectedFilePath = activeTabId?.startsWith("file:") ? activeTabId.slice(5) : undefined;

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const focusTool = (tool: RightToolTab, url?: string) => {
      if (url) setBrowserUrl(url);
      setActiveTool(tool);
      if (!openRef.current) onToggleRef.current();
    };
    const onWindowOpenTool = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tool?: RightToolTab; url?: string }>).detail;
      focusTool(detail?.tool ?? "browser", detail?.url);
    };
    window.addEventListener("app:open-right-tool", onWindowOpenTool);
    void listenSafe<{ url?: string; openSidebar?: boolean; focusOnly?: boolean }>("browser://open-request", (ev) => {
      if (disposed) return;
      const targetUrl = !ev.payload?.focusOnly && typeof ev.payload?.url === "string" ? ev.payload.url.trim() : "";
      focusTool("browser", targetUrl || undefined);
    }).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    }).catch(() => {});
    return () => {
      disposed = true;
      window.removeEventListener("app:open-right-tool", onWindowOpenTool);
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const sidebar = sidebarRef.current;
    const app = sidebar?.closest(".app");
    if (!sidebar || !(app instanceof HTMLElement)) return;

    const updateWidth = () => {
      app.style.setProperty(
        "--app-right-activitybar-width",
        `${sidebar.getBoundingClientRect().width}px`,
      );
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(sidebar);
    return () => {
      observer.disconnect();
      app.style.removeProperty("--app-right-activitybar-width");
    };
  }, [open]);

  const handleSelectTool = (tool: RightToolTab) => {
    setActiveTool(tool);
    if (!open) onToggle();
  };

  return (
    <>
      {open && (
        <Resizable
          edge="left"
          min={260}
          max={760}
          defaultWidth={360}
          storageKey="app.rightSidebar.width"
          className="app__right-sidebar-shell app__right-sidebar-shell--open"
          handleClassName="app__right-sidebar-handle"
          handleLabel="Drag to resize right sidebar"
        >
          <aside
            ref={sidebarRef}
            className="part auxiliarybar app__right-sidebar app__right-sidebar--open"
            aria-label="Right sidebar"
          >
            {activeTool !== "browser" && (
              <header className="app__right-sidebar-header">
                <div className="app__right-sidebar-header-left">
                  {activeTool ? (
                    <button
                      type="button"
                      className="app__right-sidebar-back"
                      aria-label="Back to Workspace tools"
                      title="Back to Workspace tools"
                      onClick={() => setActiveTool(null)}
                    >
                      <ArrowLeft size={15} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  ) : null}
                  <span>
                    {activeTool
                      ? getRightToolLabel(activeTool)
                      : showHomePane
                        ? "Workspace tools"
                        : "Conversation tools"}
                  </span>
                </div>
                <button
                  type="button"
                  className="app__right-sidebar-close"
                  aria-label="Close right sidebar"
                  title="Close right sidebar"
                  onClick={onToggle}
                >
                  <X size={16} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </header>
            )}

            {activeTool === null ? (
              <div className="app__right-sidebar-tools">
                <div className="app__activitybar-actions" role="list" aria-label="Workspace tools">
                  {RIGHT_TOOL_LIST.map(({ id, label, title }) => (
                    <button
                      key={id}
                      type="button"
                      role="listitem"
                      className="app__activitybar-action"
                      aria-label={label}
                      title={title}
                      onClick={() => handleSelectTool(id)}
                    >
                      <span className="app__activitybar-icon" aria-hidden="true">
                        {TOOL_ICONS[id]}
                      </span>
                      <span className="app__activitybar-text">
                        <span className="app__activitybar-label">{label}</span>
                        <span className="app__activitybar-desc">{title}</span>
                      </span>
                      <ChevronRight
                        size={14}
                        strokeWidth={1.75}
                        className="app__activitybar-chevron"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="app__right-sidebar-content app__right-sidebar-content--full">
                {activeTool === "browser" && (
                  <BrowserPreview
                    url={browserUrl}
                    onUrlChange={setBrowserUrl}
                    onBackToTools={() => setActiveTool(null)}
                    onClosePanel={onToggle}
                  />
                )}
                {activeTool === "files" && (
                  cwd ? (
                    <FileTreeView
                      rootPath={cwd}
                      selectedPath={selectedFilePath}
                      onFileSelect={(filePath) => void openFile(filePath, cwd)}
                    />
                  ) : (
                    <div className="app__right-sidebar-empty">
                      Select a project folder below to browse workspace files.
                    </div>
                  )
                )}
                {activeTool === "symbols" && <RightSymbolsPanel cwd={cwd} />}
                {activeTool === "plan" && <RightPlanPanel />}
                {activeTool === "tasks" && (
                  <RightTasksPanel cwd={cwd} onSelectWorkspace={onSelectWorkspace} />
                )}
                {activeTool === "changes" && <RightChangesPanel cwd={cwd} />}
              </div>
            )}
          </aside>
        </Resizable>
      )}
    </>
  );
}
