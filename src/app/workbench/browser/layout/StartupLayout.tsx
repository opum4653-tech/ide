/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Folder, FolderOpen, GitBranch, Settings, Terminal } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useCommandHandler, useKeybindingLabel } from "@app/keybinding";
import { TitleBar } from "@app/shell";
import { SidebarHeaderActions } from "@app/sidebar";
import { SkeletonShapeBlock, WorkbenchWatermark } from "@app/primitives";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TerminalViewHost, getTerminalService } from "@app/terminal/TerminalViewHost";
import { openOne } from "@app/platform/electronApi";
import { IS_MACOS } from "@app/platform/platform";
import { localize } from "@app/nls";
import { StartupBrandHeader } from "./StartupBrandHeader";
import { WorkspacePanel } from "./WorkspacePanel";
import { RightSidebar } from "./RightSidebar";
import { SidebarSurface } from "./SidebarSurface";
import { SignInSurface } from "./IDELayoutOverlays";
import type { AppShellRuntime, SettingsSection } from "../app/types";
import { formatWorkspaceLabel, type StartupView } from "../app/startupState";
import { StartupActionModal, type StartupActionModalMode } from "../app/StartupActionModal";
import {
  createOnboardingHistory,
  moveOnboardingHistory,
  pushOnboardingRoute,
  type OnboardingHistoryState,
} from "./onboardingState";
import { StartupOnboarding, type StartupOnboardingStage } from "./StartupOnboarding";
import { mergeRecentProjects } from "./startupHistory";
import { useSessionsStore } from "../stores/sessionsStore";

const SettingsPanel = lazy(() =>
  import("@app/settings").then((m) => ({ default: m.SettingsPanel })),
);


export interface StartupLayoutProps {
  runtime: AppShellRuntime;
  skipOnboarding?: boolean;
  onOnboardingComplete?: () => void;
  onEnterWorkspace: (cwd?: string) => void;
}

export function StartupLayout({
  runtime,
  skipOnboarding = false,
  onOnboardingComplete,
  onEnterWorkspace,
}: StartupLayoutProps) {
  const [navHistory, setNavHistory] = useState<OnboardingHistoryState>(() =>
    createOnboardingHistory(skipOnboarding ? "home" : "welcome"),
  );
  const currentRoute = navHistory.entries[navHistory.index] ?? (skipOnboarding ? "home" : "welcome");
  const onboardingStage: StartupOnboardingStage | null =
    currentRoute === "welcome" || currentRoute === "setup" ? currentRoute : null;
  const startupView: StartupView = currentRoute === "settings" ? "settings" : "welcome";
  const canNavigateBack = navHistory.index > 0;
  const canNavigateForward = navHistory.index < navHistory.entries.length - 1;

  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [enteringCwd, setEnteringCwd] = useState<string | null>(null);
  const [actionModal, setActionModal] = useState<StartupActionModalMode>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const storeWorkspaces = useSessionsStore((s) => s.workspaces);

  const toggleSidebar = useCallback(() => setSidebarOpen((o) => !o), []);
  const toggleRightSidebar = useCallback(() => setRightSidebarOpen((o) => !o), []);
  const toggleTerminal = useCallback(() => setTerminalOpen((o) => !o), []);
  const terminalShortcut = useKeybindingLabel("workbench.action.terminal.toggleTerminal");

  useCommandHandler(
    "workbench.action.terminal.toggleTerminal",
    onboardingStage ? undefined : toggleTerminal,
  );

  useEffect(() => {
    if (onboardingStage) return;
    const onToggleTerminal = () => toggleTerminal();
    const onOpenTerminal = (event: Event) => {
      const detail = (event as CustomEvent<{
        ptySessionId?: string;
        command?: string;
        cwd?: string;
        output?: string;
        exitCode?: number;
        language?: string;
        title?: string;
      }>).detail;
      if (detail) {
        getTerminalService().queueCommandInvocation(detail);
      }
      setTerminalOpen(true);
    };
    window.addEventListener("app:toggle-terminal", onToggleTerminal);
    window.addEventListener("app:open-terminal", onOpenTerminal);
    return () => {
      window.removeEventListener("app:toggle-terminal", onToggleTerminal);
      window.removeEventListener("app:open-terminal", onOpenTerminal);
    };
  }, [toggleTerminal, onboardingStage]);

  const launchWorkspace = useCallback(
    async (cwd: string) => {
      setEnteringCwd(cwd);
      try {
        await Promise.resolve(runtime.handleSelectWorkspace(cwd));
      } finally {
        setEnteringCwd(null);
        onEnterWorkspace(cwd);
      }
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
        runtime.setToast(`Failed to open folder: ${String(err).replace(/^Error:\s*/u, "")}`, {
          kind: "warning",
        });
      }
    },
    [launchWorkspace, runtime],
  );

  const navigateOnboardingBack = useCallback(() => {
    setNavHistory((prev) => moveOnboardingHistory(prev, -1).state);
  }, []);

  const navigateOnboardingForward = useCallback(() => {
    setNavHistory((prev) => moveOnboardingHistory(prev, 1).state);
  }, []);

  const openStartupSettings = useCallback((section: SettingsSection = "model") => {
    setSettingsSection(section);
    setNavHistory((prev) => pushOnboardingRoute(prev, "settings"));
  }, []);

  const completeOnboarding = useCallback(() => {
    setNavHistory((prev) => pushOnboardingRoute(prev, "home"));
    onOnboardingComplete?.();
  }, [onOnboardingComplete]);

  const recentProjects = mergeRecentProjects(
    storeWorkspaces.length > 0 ? storeWorkspaces : runtime.workspaces,
    4,
  );

  return (
    <div
      className={"app startup-layout" + (IS_MACOS ? " app--macos" : "")}
      data-testid="startup-layout"
    >
      {(!IS_MACOS || Boolean(onboardingStage && startupView !== "settings")) && (
        <TitleBar
          minimal={Boolean(onboardingStage && startupView !== "settings")}
          onPlaceholder={() => {}}
          onGoHome={() => {
            setNavHistory((prev) =>
              pushOnboardingRoute(prev, onboardingStage ? "welcome" : "home"),
            );
          }}
          onNewSession={() => onEnterWorkspace()}
          onSelectWorkspace={launchWorkspace}
          onOpenSettings={() => openStartupSettings("general")}
          onOpenSearch={() => {}}
          canNavigateBack={canNavigateBack}
          canNavigateForward={canNavigateForward}
          onNavigateBack={navigateOnboardingBack}
          onNavigateForward={navigateOnboardingForward}
          actions={
            <>
              <button
                type="button"
                className="titlebar__settings-button"
                aria-label="Settings"
                title="Settings"
                onClick={() => openStartupSettings("general")}
              >
                <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              {!onboardingStage && (
                <>
                  <SidebarHeaderActions
                    sidebarCollapsed={!sidebarOpen}
                    onToggleSidebar={toggleSidebar}
                  />
                  <button
                    type="button"
                    className="sidebar__icon-btn"
                    aria-label={terminalOpen ? "Hide terminal" : "Show terminal"}
                    title={terminalShortcut ? `Toggle Terminal (${terminalShortcut})` : "Toggle Terminal"}
                    onClick={toggleTerminal}
                  >
                    <span
                      className={
                        terminalOpen
                          ? "codicon codicon-layout-panel"
                          : "codicon codicon-layout-panel-off"
                      }
                      aria-hidden="true"
                    />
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
              )}
            </>
          }
        />
      )}

      <div className="app__body startup-layout__body">
        <div className="app__body-row">
          {!onboardingStage && sidebarOpen && (
            <ErrorBoundary compact title="An error occurred in sidebar view">
              <SidebarSurface
                onNewSession={() => {
                  runtime.setSidebarCollapsed(false);
                  runtime.handleNewSession();
                  onEnterWorkspace();
                }}
                onSelect={(sessionId) => {
                  runtime.setSidebarCollapsed(false);
                  runtime.handleSelectSession(sessionId);
                  onEnterWorkspace();
                }}
                onNavigate={(view) => {
                  runtime.setSidebarCollapsed(false);
                  runtime.handleNavigate(view);
                  onEnterWorkspace();
                }}
                onOpenSearch={() => {
                  runtime.setSidebarCollapsed(false);
                  runtime.setSearchOpen(true);
                  onEnterWorkspace();
                }}
                onOpenSettings={() => openStartupSettings("general")}
                onOpenSettingsSection={(section: string) =>
                  openStartupSettings(section as SettingsSection)
                }
                onOpenProject={(projectId) => {
                  runtime.setSidebarCollapsed(false);
                  runtime.handleOpenProjectFromSidebar(projectId);
                  onEnterWorkspace();
                }}
                onStartProjectConversation={(projectId) => {
                  runtime.setSidebarCollapsed(false);
                  void runtime.handleStartProjectConversation(projectId);
                  onEnterWorkspace();
                }}
                activeWorkspaceCwd={runtime.selectedWorkspaceCwd}
                onSelectWorkspace={(cwd) => {
                  runtime.setSidebarCollapsed(false);
                  void launchWorkspace(cwd);
                }}
                onToggleCollapse={() => setSidebarOpen(false)}
                activeNav={startupView === "settings" ? "Settings" : ""}
              />
            </ErrorBoundary>
          )}
          <div className="app__workspace-content">
          <div className="app__workspace-column">
            <WorkspacePanel>
              {enteringCwd ? (
                <main className="startup-settings" role="status" aria-label="Opening workspace">
                  <div className="startup-settings__body">
                    <SkeletonShapeBlock shape="chat-thread" />
                  </div>
                </main>
              ) : startupView === "settings" ? (
                <main className="startup-settings" data-testid="startup-settings">
                  <div className="startup-settings__body">
                    <Suspense
                      fallback={<SkeletonShapeBlock shape="settings-group" count={4} />}
                    >
                      <SettingsPanel
                        open
                        embedded
                        onClose={() => {
                          setNavHistory((prev) => {
                            const moved = moveOnboardingHistory(prev, -1);
                            return moved.route ? moved.state : pushOnboardingRoute(prev, "home");
                          });
                        }}
                        onModelsChanged={runtime.refreshModels}
                        initialSection={settingsSection}
                        onOpenDataDirPicker={() => runtime.setDataDirOpen(true)}
                      />
                    </Suspense>
                  </div>
                </main>
              ) : onboardingStage ? (
                <StartupOnboarding
                  stage={onboardingStage}
                  runtime={runtime}
                  onStageChange={(nextStage) =>
                    setNavHistory((prev) => pushOnboardingRoute(prev, nextStage))
                  }
                  onOpenSettingsSection={(section) => openStartupSettings(section)}
                  onComplete={completeOnboarding}
                />
              ) : (
                <main
                  className="startup-welcome startup-welcome--cursor"
                  data-testid="startup-welcome"
                >
                  <WorkbenchWatermark
                    surface="startup"
                    backdrop
                    showShortcuts={false}
                  />
                  <div className="startup-welcome__inner startup-cursor__inner">
                    <div className="startup-cursor__stage wb-spring-in">
                      <div className="startup-cursor__center" data-testid="startup-home-center">
                        <StartupBrandHeader />

                    <div className="startup-cursor__grid">
                      <button
                        type="button"
                        className="startup-cursor__card"
                        onClick={() => void handlePickProject("Open Project")}
                      >
                        <FolderOpen
                          size={14}
                          strokeWidth={1.75}
                          className="startup-cursor__card-icon"
                        />
                        <span className="startup-cursor__card-label">Open project</span>
                      </button>

                      <button
                        type="button"
                        className="startup-cursor__card"
                        onClick={() => setActionModal("clone")}
                      >
                        <GitBranch
                          size={14}
                          strokeWidth={1.75}
                          className="startup-cursor__card-icon"
                        />
                        <span className="startup-cursor__card-label">Clone repo</span>
                      </button>

                      <button
                        type="button"
                        className="startup-cursor__card"
                        onClick={() => setActionModal("ssh")}
                      >
                        <Terminal
                          size={14}
                          strokeWidth={1.75}
                          className="startup-cursor__card-icon"
                        />
                        <span className="startup-cursor__card-label">Connect via SSH</span>
                      </button>

                      <button
                        type="button"
                        className="startup-cursor__card"
                        onClick={() => openStartupSettings("general")}
                      >
                        <Settings
                          size={14}
                          strokeWidth={1.75}
                          className="startup-cursor__card-icon"
                        />
                        <span className="startup-cursor__card-label">Settings</span>
                      </button>
                    </div>

                    {recentProjects.length > 0 && (
                      <div className="startup-cursor__recent" data-testid="startup-recent-projects">
                        <div className="startup-cursor__recent-header">Recent projects</div>
                        <div className="startup-cursor__recent-list">
                          {recentProjects.slice(0, 4).map((ws) => (
                            <button
                              key={ws.cwd}
                              type="button"
                              className="startup-cursor__recent-row"
                              onClick={() => launchWorkspace(ws.cwd)}
                              title={ws.cwd}
                            >
                              <span className="startup-cursor__recent-left">
                                <Folder size={14} strokeWidth={1.9} aria-hidden="true" />
                                <span className="startup-cursor__recent-name">
                                  {ws.title || formatWorkspaceLabel(ws.cwd)}
                                </span>
                              </span>
                              <span className="startup-cursor__recent-path">{ws.cwd}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                      </div>
                    </div>
                  </div>
                </main>
              )}
            </WorkspacePanel>
          </div>
          {!onboardingStage ? (
            <RightSidebar
              open={rightSidebarOpen}
              showHomePane={true}
              onToggle={toggleRightSidebar}
              workspaces={runtime.workspaces}
              onSelectWorkspace={launchWorkspace}
            />
          ) : null}
          </div>
        </div>
        {!onboardingStage ? (
          <TerminalViewHost
            open={terminalOpen}
            cwd={runtime.selectedWorkspaceCwd ?? undefined}
            onClose={() => setTerminalOpen(false)}
          />
        ) : null}
      </div>

      {!onboardingStage ? (
        <StartupActionModal
          mode={actionModal}
          onClose={() => setActionModal(null)}
          onOpenWorkspace={launchWorkspace}
        />
      ) : null}

      <Suspense fallback={null}>
        <SignInSurface
          open={runtime.signInOpen}
          onClose={() => runtime.setSignInOpen(false)}
          onSessionChange={runtime.setCasdoorSession}
          onOpenSettings={() => {
            runtime.setSignInOpen(false);
            openStartupSettings("general");
          }}
          onToast={runtime.showToast}
        />
      </Suspense>
    </div>
  );
}
