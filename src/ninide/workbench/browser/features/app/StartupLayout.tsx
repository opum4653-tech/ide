/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  ArrowUpRight,
  FolderOpen,
  GitBranch,
  Settings2,
  Terminal,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useState } from "react";
import { TitleBar } from "@ninide/ui-shell";
import { openOne } from "@ninide/platform/electron-api";
import { IS_MACOS } from "@ninide/platform/platform";
import logoMarkUrl from "@/assets/ninideLogo.svg";
import { AppStatusBar } from "./AppStatusBar";
import { RightSidebar } from "./RightSidebar";
import type { AppShellRuntime, SettingsSection } from "./types";
import { formatWorkspaceLabel, type StartupView } from "./startupState";
import { StartupActionModal, type StartupActionModalMode } from "./StartupActionModal";

const SettingsPanel = lazy(() =>
  import("@ninide/ui-settings").then((m) => ({ default: m.SettingsPanel })),
);

export interface StartupLayoutProps {
  runtime: AppShellRuntime;
  onEnterWorkspace: (cwd?: string) => void;
}

export function StartupLayout({ runtime, onEnterWorkspace }: StartupLayoutProps) {
  const [startupView, setStartupView] = useState<StartupView>("welcome");
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("model");
  const [enteringCwd, setEnteringCwd] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<StartupActionModalMode>(null);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);

  const toggleRightSidebar = useCallback(() => setRightSidebarOpen((o) => !o), []);

  const launchWorkspace = useCallback(
    (cwd: string) => {
      setEnteringCwd(cwd);
      runtime.handleSelectWorkspace(cwd);
      window.setTimeout(() => {
        setEnteringCwd(null);
        onEnterWorkspace(cwd);
      }, 220);
    },
    [runtime, onEnterWorkspace],
  );

  const handlePickProject = useCallback(
    async (title: string) => {
      try {
        const picked = await openOne({
          directory: true,
          multiple: false,
          title,
        });
        if (picked) {
          launchWorkspace(picked);
        }
      } catch (err) {
        runtime.setToast(
          `Failed to open folder: ${String(err).replace(/^Error:\s*/u, "")}`,
          { kind: "warning" },
        );
      }
    },
    [launchWorkspace, runtime],
  );

  const openStartupSettings = useCallback((section: SettingsSection = "model") => {
    setSettingsSection(section);
    setStartupView("settings");
  }, []);

  const recentWorkspaces = runtime.workspaces.filter((ws) => Boolean(ws.cwd));

  return (
    <div
      className={"app startup-layout" + (IS_MACOS ? " app--macos" : "")}
      data-testid="startup-layout"
    >
      {!IS_MACOS && (
        <TitleBar
          onPlaceholder={() => {}}
          onGoHome={() => setStartupView("welcome")}
          onNewSession={() => onEnterWorkspace()}
          onSelectWorkspace={launchWorkspace}
          onOpenSettings={() => openStartupSettings("general")}
          onOpenShortcuts={() => runtime.setShortcutsOpen(true)}
          onOpenSearch={() => {}}
          canNavigateBack={startupView === "settings"}
          canNavigateForward={false}
          onNavigateBack={() => setStartupView("welcome")}
          onNavigateForward={() => {}}
          actions={
            <>
              <button
                type="button"
                className="titlebar__settings-button"
                aria-label="Settings"
                title="Settings"
                onClick={() => openStartupSettings("general")}
              >
                <Settings2 size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="sidebar__icon-btn"
                aria-label={rightSidebarOpen ? "Hide right sidebar" : "Show right sidebar"}
                title={rightSidebarOpen ? "Hide right sidebar" : "Show right sidebar"}
                onClick={toggleRightSidebar}
              >
                <span
                  className={
                    rightSidebarOpen
                      ? "codicon codicon-layout-sidebar-right"
                      : "codicon codicon-layout-sidebar-right-off"
                  }
                  aria-hidden="true"
                />
              </button>
            </>
          }
        />
      )}

      <div className="app__body startup-layout__body">
        <div className="app__workspace-content">
          <div className="app__workspace-panel">
            {enteringCwd ? (
        <main className="startup-loading" role="status" aria-live="polite">
          <img className="startup-loading__logo" src={logoMarkUrl} alt="" aria-hidden="true" />
          <h2 className="startup-loading__title">Initializing Workspace…</h2>
          <p className="startup-loading__path">{enteringCwd}</p>
        </main>
      ) : startupView === "settings" ? (
        <main className="startup-settings" data-testid="startup-settings">
          <div className="workspace-editor-tabs" role="tablist" aria-label="Open tabs">
            <div className="workspace-editor-tab workspace-editor-tab--active" role="tab" aria-selected={true}>
              <span className="workspace-editor-tab__label" aria-current="page">
                <Settings2 size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Settings</span>
              </span>
              <button
                type="button"
                className="workspace-editor-tab__close"
                onClick={() => setStartupView("welcome")}
                aria-label="Close Settings tab"
                title="Close Settings"
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            </div>
          </div>
          <div className="startup-settings__body">
            <Suspense
              fallback={
                <div className="startup-settings__loading">Loading settings…</div>
              }
            >
              <SettingsPanel
                open
                embedded
                onClose={() => setStartupView("welcome")}
                onModelsChanged={runtime.refreshModels}
                initialSection={settingsSection}
                onOpenDataDirPicker={() => runtime.setDataDirOpen(true)}
              />
            </Suspense>
          </div>
        </main>
      ) : (
        <main className="startup-welcome startup-welcome--cursor" data-testid="startup-welcome">
          <div className="startup-cursor__center">
            <div className="startup-cursor__brand">
              <img className="startup-cursor__logo" src={logoMarkUrl} alt="" aria-hidden="true" />
              <div className="startup-cursor__brand-text">
                <h1 className="startup-cursor__title">NINIDE</h1>
                <p className="startup-cursor__sub">
                  Local-First ·{" "}
                  <button
                    type="button"
                    className="startup-cursor__link"
                    onClick={() => openStartupSettings("model")}
                  >
                    Configure Models
                  </button>
                </p>
              </div>
            </div>

            <div className="startup-cursor__grid">
              <button
                type="button"
                className="startup-cursor__card"
                onClick={() => void handlePickProject("Open Project")}
              >
                <FolderOpen size={16} strokeWidth={1.75} className="startup-cursor__card-icon" />
                <span className="startup-cursor__card-label">Open project</span>
              </button>

              <button
                type="button"
                className="startup-cursor__card"
                onClick={() => setActionModal("clone")}
              >
                <GitBranch size={16} strokeWidth={1.75} className="startup-cursor__card-icon" />
                <span className="startup-cursor__card-label">Clone repo</span>
              </button>

              <button
                type="button"
                className="startup-cursor__card"
                onClick={() => setActionModal("ssh")}
              >
                <Terminal size={16} strokeWidth={1.75} className="startup-cursor__card-icon" />
                <span className="startup-cursor__card-label">Connect via SSH</span>
              </button>

              <button
                type="button"
                className="startup-cursor__card"
                onClick={() => openStartupSettings("general")}
              >
                <Settings2 size={16} strokeWidth={1.75} className="startup-cursor__card-icon" />
                <span className="startup-cursor__card-label">Settings</span>
              </button>
            </div>

            {recentWorkspaces.length > 0 && (
              <div className="startup-cursor__recent">
                <div className="startup-cursor__recent-header">Recent projects</div>
                <div className="startup-cursor__recent-list">
                  {recentWorkspaces.slice(0, 4).map((ws) => (
                    <button
                      key={ws.cwd}
                      type="button"
                      className="startup-cursor__recent-row"
                      onClick={() => launchWorkspace(ws.cwd)}
                      title={ws.cwd}
                    >
                      <span className="startup-cursor__recent-name">
                        {ws.title || formatWorkspaceLabel(ws.cwd)}
                      </span>
                      <span className="startup-cursor__recent-path">{ws.cwd}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="startup-cursor__footer">
            <button
              type="button"
              className="startup-cursor__pill"
              onClick={() => onEnterWorkspace()}
            >
              <span>Try a new window for running parallel agents</span>
              <ArrowUpRight size={13} strokeWidth={1.75} />
            </button>
          </div>
          </main>
        )}
          </div>
          <RightSidebar
            open={rightSidebarOpen}
            showHomePane={true}
            onToggle={toggleRightSidebar}
            workspaces={runtime.workspaces}
            onSelectWorkspace={launchWorkspace}
          />
        </div>
      </div>

      <AppStatusBar runtime={runtime} />

      <StartupActionModal
        mode={actionModal}
        onClose={() => setActionModal(null)}
        onOpenWorkspace={launchWorkspace}
      />
    </div>
  );
}
