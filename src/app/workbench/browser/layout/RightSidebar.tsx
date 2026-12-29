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
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Resizable, WorkbenchWatermark } from "@app/primitives";
import { BrowserPreview, FileTreeView } from "@app/workbench";
import type { WorkspaceInfo } from "@app/contract/ninsorAgentClient";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import {
  getRightToolLabel,
  RIGHT_TOOL_LIST,
  type RightToolMenuItem,
  type RightToolTab,
} from "./rightSidebarController";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";
import { RightPlanPanel } from "./RightPlanPanel";
import { RightTasksPanel } from "./RightTasksPanel";
import { RightSymbolsPanel } from "./RightSymbolsPanel";
import { RightChangesPanel } from "./RightChangesPanel";
import { RightToolMoreMenu } from "./RightToolMoreMenu";

interface RightSidebarProps {
  visible?: boolean;
  open: boolean;
  editorOpen?: boolean;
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
  editorOpen = false,
  showHomePane,
  onToggle,
  cwd,
  onSelectWorkspace,
}: RightSidebarProps) {
  const [activeTool, setActiveTool] = useState<RightToolTab | null>(null);
  const [panelMenuItems, setPanelMenuItems] = useState<readonly RightToolMenuItem[]>([]);
  const sidebarRef = useRef<HTMLElement>(null);
  const openRef = useRef(open);
  const onToggleRef = useRef(onToggle);
  openRef.current = open;
  onToggleRef.current = onToggle;
  const openFile = useWorkspaceTabsStore((s) => s.openFile);
  const activeTabId = useWorkspaceTabsStore((s) => s.activeTabId);
  const selectedFilePath = activeTabId?.startsWith("file:") ? activeTabId.slice(5) : undefined;

  const handleMenuItemsChange = useCallback((items: readonly RightToolMenuItem[]) => {
    setPanelMenuItems(items);
  }, []);

  useEffect(() => {
    setPanelMenuItems([]);
  }, [activeTool]);

  const headerMenuItems = useMemo<readonly RightToolMenuItem[]>(() => {
    if (activeTool === "files") {
      return [
        {
          id: "refresh-files",
          label: "Refresh files",
          disabled: !cwd,
          onSelect: () => {
            if (cwd) useLiveStatusStore.getState().bumpFsChange(cwd);
          },
        },
      ];
    }
    return panelMenuItems;
  }, [activeTool, cwd, panelMenuItems]);

  useEffect(() => {
    const onWindowOpenTool = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tool?: RightToolTab }>).detail;
      setActiveTool(detail?.tool ?? "browser");
      if (!openRef.current) onToggleRef.current();
    };
    window.addEventListener("app:open-right-tool", onWindowOpenTool);
    return () => {
      window.removeEventListener("app:open-right-tool", onWindowOpenTool);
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
          min={editorOpen ? 220 : 260}
          max={760}
          maxViewportFraction={editorOpen ? 0.25 : 0.34}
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
            <header className="app__right-sidebar-header">
              <div className="app__right-sidebar-header-left">
                {activeTool ? (
                  <button
                    type="button"
                    className="sidebar__icon-btn"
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
              <div className="app__right-sidebar-header-right">
                {activeTool && headerMenuItems.length > 0 ? (
                  <RightToolMoreMenu
                    items={headerMenuItems}
                    ariaLabel={`${getRightToolLabel(activeTool)} options`}
                  />
                ) : null}
                <button
                  type="button"
                  className="sidebar__icon-btn"
                  aria-label="Hide right sidebar"
                  title="Hide right sidebar"
                  onClick={onToggle}
                >
                  <span
                    className="codicon codicon-layout-sidebar-right"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </header>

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
                    onBackToTools={() => setActiveTool(null)}
                    onClosePanel={onToggle}
                    onMenuItemsChange={handleMenuItemsChange}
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
                    <WorkbenchWatermark
                      surface="sidebar"
                      compact
                      subtitle="Select a project folder below to browse workspace files."
                    />
                  )
                )}
                {activeTool === "symbols" && (
                  <RightSymbolsPanel cwd={cwd} onMenuItemsChange={handleMenuItemsChange} />
                )}
                {activeTool === "plan" && (
                  <RightPlanPanel onMenuItemsChange={handleMenuItemsChange} />
                )}
                {activeTool === "tasks" && (
                  <RightTasksPanel
                    cwd={cwd}
                    onSelectWorkspace={onSelectWorkspace}
                    onMenuItemsChange={handleMenuItemsChange}
                  />
                )}
                {activeTool === "changes" && (
                  <RightChangesPanel cwd={cwd} onMenuItemsChange={handleMenuItemsChange} />
                )}
              </div>
            )}
          </aside>
        </Resizable>
      )}
    </>
  );
}
