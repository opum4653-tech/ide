import { FileDiff, FolderTree, Globe, ListTodo, PanelRight, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Resizable } from "@ninide/ui-primitives";
import { BrowserPreview } from "@ninide/ui-workbench";
import { WorkspacePicker } from "@ninide/ui-shell";
import type { WorkspaceInfo } from "@/lib/agent/pi-client";

interface RightSidebarProps {
  visible: boolean;
  open: boolean;
  showHomePane: boolean;
  onToggle(): void;
  cwd?: string;
  workspaces: WorkspaceInfo[];
  onSelectWorkspace(cwd: string): void;
}

export function RightSidebar({ visible, open, showHomePane, onToggle, cwd, workspaces, onSelectWorkspace }: RightSidebarProps) {
  const [browserUrl, setBrowserUrl] = useState("");
  const sidebarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const sidebar = sidebarRef.current;
    const app = sidebar?.closest(".app");
    if (!sidebar || !(app instanceof HTMLElement)) return;

    const updateWidth = () => {
      app.style.setProperty(
        "--ninide-right-activitybar-width",
        `${sidebar.getBoundingClientRect().width}px`,
      );
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(sidebar);
    return () => {
      observer.disconnect();
      app.style.removeProperty("--ninide-right-activitybar-width");
    };
  }, [open]);

  return (
    <>
      {visible && (
        <button
          type="button"
          className="main-topbar__btn app__right-sidebar-toggle"
          aria-label={open ? "Hide right sidebar" : "Show right sidebar"}
          aria-controls="ob-right-activity-tools"
          aria-expanded={open}
          aria-pressed={open}
          title={open ? "Hide right sidebar" : "Show right sidebar"}
          onClick={onToggle}
        >
          <PanelRight size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      {visible && <Resizable
        edge="left"
        min={260}
        max={480}
        defaultWidth={320}
        storageKey="ninide.rightSidebar.width"
        disabled={!open}
        className={
          "app__right-sidebar-shell " +
          (open
            ? "app__right-sidebar-shell--open"
            : "app__right-sidebar-shell--floating")
        }
        handleClassName="app__right-sidebar-handle"
        handleLabel="Drag to resize right sidebar"
      >
        <aside
          ref={sidebarRef}
          className={"app__right-sidebar " + (open ? "app__right-sidebar--open" : "app__right-sidebar--floating")}
          aria-label={open ? "Right sidebar" : "Right activity bar"}
        >
          {open && (
            <header className="app__right-sidebar-header">
              <span>{showHomePane ? "Workspace tools" : "Conversation tools"}</span>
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
          <div className="app__right-sidebar-tools" id="ob-right-activity-tools">
            {showHomePane && (
              <HomeActivityBarActions open={open} onOpenSidebar={onToggle} />
            )}
          </div>
          {open && showHomePane && (
            <div className="app__right-sidebar-content">
              <BrowserPreview url={browserUrl} onUrlChange={setBrowserUrl} />
            </div>
          )}
          {open && (
            <div className="app__right-sidebar-project">
              <WorkspacePicker
                cwd={cwd}
                workspaces={workspaces}
                onSelectWorkspace={onSelectWorkspace}
              />
            </div>
          )}
        </aside>
      </Resizable>}
    </>
  );
}

function HomeActivityBarActions({
  open,
  onOpenSidebar,
}: {
  open: boolean;
  onOpenSidebar(): void;
}) {
  const actions: {
    label: string;
    disabled?: boolean;
    title?: string;
    icon: ReactNode;
    onClick?: () => void;
  }[] = [
    {
      label: "Plan",
      disabled: true,
      title: "Available after starting a conversation",
      icon: <ListTodo size={16} strokeWidth={1.75} />,
    },
    {
      label: "Tasks",
      disabled: true,
      title: "Available after starting a conversation",
      icon: <ListTodo size={16} strokeWidth={1.75} />,
    },
    {
      label: "File changes",
      disabled: true,
      title: "Available after starting a conversation",
      icon: <FileDiff size={16} strokeWidth={1.75} />,
    },
    {
      label: "File tree",
      disabled: true,
      title: "Available after starting a conversation",
      icon: <FolderTree size={16} strokeWidth={1.75} />,
    },
    {
      label: "Browser",
      title: "Browser preview",
      icon: <Globe size={16} strokeWidth={1.75} />,
      onClick: open ? undefined : onOpenSidebar,
    },
  ];

  return (
    <div className="app__activitybar-actions" role="toolbar" aria-label="Workspace tools">
      {actions.map(({ label, disabled, title, icon, onClick }) => (
        <button
          key={label}
          type="button"
          className={
            "app__activitybar-action" +
            ""
          }
          aria-label={label}
          aria-pressed={false}
          disabled={disabled}
          title={title ?? label}
          onClick={onClick}
        >
          {icon}
          <span className="app__activitybar-label">{label}</span>
        </button>
      ))}
    </div>
  );
}
