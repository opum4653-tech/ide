/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Folder, FolderOpen, GitBranch, Settings, Terminal } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useCommandHandler, useKeybindingLabel } from "@app/keybinding";
import { TitleBar } from "@app/shell";
import { SidebarHeaderActions } from "@app/sidebar";
import { Button, SkeletonShapeBlock } from "@app/primitives";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TerminalViewHost } from "@app/terminal/TerminalViewHost";
import { openOne } from "@app/platform/electronApi";
import { IS_MACOS } from "@app/platform/platform";
import { localize } from "@app/nls";
import logoMarkUrl from "@/assets/appLogo.svg";
import { StartupBrandHeader } from "./StartupBrandHeader";
import { WorkspacePanel } from "./WorkspacePanel";
import { RightSidebar } from "./RightSidebar";
import { SidebarSurface } from "./SidebarSurface";
import { SignInSurface } from "./IDELayoutOverlays";
import type { AppShellRuntime, SettingsSection } from "../app/types";
import { formatWorkspaceLabel, type StartupView } from "../app/startupState";
import { StartupActionModal, type StartupActionModalMode } from "../app/StartupActionModal";
import { composeImportedConversationPrompt } from "./onboardingState";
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
  const [startupView, setStartupView] = useState<StartupView>("welcome");
  const [onboardingStage, setOnboardingStage] = useState<StartupOnboardingStage | null>(() =>
    skipOnboarding ? null : "welcome",
  );
  const [conversationTranscript, setConversationTranscript] = useState("");
  const [importingConversation, setImportingConversation] = useState(false);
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
    window.addEventListener("app:toggle-terminal", onToggleTerminal);
    return () => {
      window.removeEventListener("app:toggle-terminal", onToggleTerminal);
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

  const openStartupSettings = useCallback((section: SettingsSection = "model") => {
    setSettingsSection(section);
    setStartupView("settings");
  }, []);

  const completeOnboarding = useCallback(() => {
    setStartupView("welcome");
    setOnboardingStage(null);
    onOnboardingComplete?.();
  }, [onOnboardingComplete]);

  const recentProjects = mergeRecentProjects(
    storeWorkspaces.length > 0 ? storeWorkspaces : runtime.workspaces,
    4,
  );

  const startWithImportedContext = useCallback(async () => {
    const transcript = conversationTranscript.trim();
    if (!transcript || importingConversation) return;
    const prompt = composeImportedConversationPrompt(transcript);
    setImportingConversation(true);
    try {
      const picked = await openOne({
        directory: true,
        multiple: false,
        title: localize(
          "startup.onboarding.importProjectTitle",
          "Choose a project for this conversation",
        ),
      });
      if (!picked) return;
      if (onboardingStage) completeOnboarding();
      await launchWorkspace(picked);
      await runtime.handleSendNew(prompt);
      setConversationTranscript("");
    } catch (error) {
      runtime.setToast(
        localize(
          "startup.onboarding.importFailed",
          "Could not start a session from this conversation: {0}",
          String(error).replace(/^Error:\s*/u, ""),
        ),
        { kind: "error" },
      );
    } finally {
      setImportingConversation(false);
    }
  }, [
    conversationTranscript,
    importingConversation,
    onboardingStage,
    completeOnboarding,
    launchWorkspace,
    runtime,
  ]);

  return (
    <div
      className={"app startup-layout" + (IS_MACOS ? " app--macos" : "")}
      data-testid="startup-layout"
    >
      {!IS_MACOS && (
        <TitleBar
          minimal={Boolean(onboardingStage && startupView !== "settings")}
          onPlaceholder={() => {}}
          onGoHome={() => {
            setStartupView("welcome");
            if (onboardingStage) setOnboardingStage("welcome");
          }}
          onNewSession={() => onEnterWorkspace()}
          onSelectWorkspace={launchWorkspace}
          onOpenSettings={() => openStartupSettings("general")}
          onOpenSearch={() => {}}
          canNavigateBack={startupView === "settings" || onboardingStage === "setup"}
          canNavigateForward={false}
          onNavigateBack={() => {
            if (startupView === "settings") setStartupView("welcome");
            else if (onboardingStage === "setup") setOnboardingStage("welcome");
          }}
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
                <main className="startup-loading" role="progressbar" aria-label="Loading">
                  <img
                    className="startup-loading__logo"
                    src={logoMarkUrl}
                    alt=""
                    aria-hidden="true"
                  />
                  <div className="startup-loading__track" aria-hidden="true">
                    <div className="startup-loading__bar" />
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
                        onClose={() => setStartupView("welcome")}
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
                  transcript={conversationTranscript}
                  importing={importingConversation}
                  onStageChange={setOnboardingStage}
                  onTranscriptChange={setConversationTranscript}
                  onOpenAgentSettings={() => openStartupSettings("agents")}
                  onImportConversation={() => void startWithImportedContext()}
                  onComplete={completeOnboarding}
                />
              ) : (
                <main
                  className="startup-welcome startup-welcome--cursor"
                  data-testid="startup-welcome"
                >
                  <div className="startup-welcome__inner startup-cursor__inner">
                    <div className="startup-cursor__stage wb-spring-in">
                      <div className="startup-cursor__center" data-testid="startup-home-center">
                        <StartupBrandHeader />

                    {conversationTranscript.trim() ? (
                      <div className="startup-cursor__recent" data-testid="startup-import-ready">
                        <div className="startup-cursor__recent-header">
                          {localize(
                            "startup.onboarding.importReadyTitle",
                            "Conversation context ready",
                          )}
                        </div>
                        <p className="startup-welcome__subtitle">
                          {localize(
                            "startup.onboarding.importReadyDescription",
                            "Start a new session with the reviewed transcript as its initial context.",
                          )}
                        </p>
                        <div className="startup-welcome__actions">
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={importingConversation}
                            onClick={() => void startWithImportedContext()}
                          >
                            {importingConversation
                              ? localize("startup.onboarding.importing", "Opening project...")
                              : localize(
                                  "startup.onboarding.importAction",
                                  "Choose Project and Start",
                                )}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={importingConversation}
                            onClick={() => setConversationTranscript("")}
                          >
                            {localize("startup.onboarding.discardContext", "Discard context")}
                          </Button>
                        </div>
                      </div>
                    ) : null}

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
