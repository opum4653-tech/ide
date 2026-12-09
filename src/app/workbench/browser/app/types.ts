/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Dispatch, SetStateAction } from "react";
import type { InitResult, WorkspaceInfo } from "@app/ui-contract/pi-client";
import type { ModelOption } from "@app/ui-workbench";
import type { CasdoorSessionView } from "@/lib/casdoor/casdoorClient";
import type { CasdoorLifecycleEvent } from "@app/auth-casdoor";
import type { UserContentPart } from "@app/ui-state/session-store";
import type { ProjectMeta } from "@app/ui-state/projects-store";
import type { AgentEntry } from "@app/shared-types";

export type SettingsSection =
  | "general"
  | "model"
  | "agents"
  | "about"
  | "shortcuts"
  | "personalize"
  | "assistant"
  | "agent-settings"
  | "data"
  | "security"
  | "help"
  | "diagnostics"
  | "notifications"
  | "linking"
  | "members"
  | "policy"
  | "resources"
  | "sessions"
  | "introspect"
  | "health"
  | "agent-mail"
  | "billing"
  | "pricing"
  | "reconciliation"
  | "wallet"
  | "webhooks";

export interface ToastActionSpec {
  label: string;
  hint?: string;
  onClick: () => void;
}

export interface ToastOptions {
  action?: ToastActionSpec;
  kind?: "info" | "warning" | "error";
  ttlMs?: number;
  id?: string;
}

export interface ExtensionUiBySession {
  statuses: Record<string, string>;
  widgets: Record<string, string[]>;
  workingMessage?: string;
  workingVisible?: boolean;
  workingIndicator?: unknown;
  hiddenThinkingLabel?: string;
  toolsExpanded?: boolean;
}

export interface AgentSessionEvents {
  resubscribe(): Promise<void>;
  truncations: Map<string, import("@/components/TruncationBanner").TruncationInfo>;
  dismissTruncation(sessionId: string): void;
  restoreTruncation(sessionId: string): Promise<void>;
}

export interface AppShellRuntime {
   
  init: InitResult | null;
  initError: string | null;
  apiReady: boolean;

  toastQueue: readonly import("@app/ui-state/toast-store").ToastEntry[];
  dismissToast(id: string): void;

  setShortcutsOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsSection: Dispatch<SetStateAction<SettingsSection>>;
  settingsSection: SettingsSection;

  settingsOpen: boolean;
  shortcutsOpen: boolean;
  searchOpen: boolean;
  trustRequest: { cwd?: string; reason?: string } | null;
  placeholderView: string | null;
  selectedWorkspaceCwd?: string | null;
  canNavigateBack: boolean;
  canNavigateForward: boolean;

  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
   
  feedbackOpen: boolean;
  setFeedbackOpen: Dispatch<SetStateAction<boolean>>;
   
  dataDirOpen: boolean;
  setDataDirOpen: Dispatch<SetStateAction<boolean>>;
   
  signInOpen: boolean;
  setSignInOpen: Dispatch<SetStateAction<boolean>>;
  openSignIn(): void;
   
  setCasdoorSession: Dispatch<SetStateAction<CasdoorSessionView | null>>;
  setTrustRequest: Dispatch<SetStateAction<{ cwd?: string; reason?: string } | null>>;
  setPlaceholderView: Dispatch<SetStateAction<string | null>>;

  sidebarCollapsed: boolean;
  setSidebarCollapsed: Dispatch<SetStateAction<boolean>>;

  currentModelId: string | undefined;
  setCurrentModelId: Dispatch<SetStateAction<string | undefined>>;
  autoModelMode: boolean;
  models: ModelOption[];
  workspaces: WorkspaceInfo[];
  switchingWorkspace: string | null;

  currentSessionId: string | undefined;
  currentTitle: string;
  streaming: boolean;

  casdoorSession: CasdoorSessionView | null;

  taskRefreshSignal: number;

  extensionText: string;
  extensionTextNonce: number;
  extensionUiBySession: Record<string, ExtensionUiBySession>;

  notifyBridgeUnavailable(): void;

  openSettings(section?: SettingsSection): void;
  showToast(message: string): void;
  setToast(message: string, opts?: ToastOptions): void;

  openAccountSettings(): void;
   
  handleLogin(): void;
   
  handleLogout(): Promise<void>;

  handleNavigate(label: string, options?: { tab?: string }): void;
  handleGoHome(): void;
  navigateBack(): void;
  navigateForward(): void;
  handleNewSession(): void;
  handlePlaceholder(label: string): void;
  handleOpenProjectFromSidebar(projectId: string): void;

  handleSendNew(text: string, content?: UserContentPart[]): Promise<void>;
  handleSendNewForPane(paneId: string, text: string, content?: UserContentPart[]): Promise<void>;
  handleSendCurrent(text: string): Promise<void>;
  handleSendForSession(sessionId: string, text: string): Promise<void>;
  handleSendContent(content: UserContentPart[]): Promise<void>;
  handleSendContentForSession(sessionId: string, content: UserContentPart[]): Promise<void>;
  handleCancel(): Promise<void>;
  handleCancelForSession(sessionId: string): Promise<void>;
  handleSelectSession(sessionId: string, sessionCwd?: string): Promise<void>;
  handleRenameTitle(newTitle: string): Promise<void>;
  handleModelChange(modelId: string): Promise<void>;
  handleAutoModelModeChange(enabled: boolean): Promise<void>;
  handleSelectWorkspace(newCwd: string): void;
  handleCloseWorkspace(): void;
  handleRewound(): Promise<void>;
  handleForked(newId: string): void;
  handleStartWithExpert(agent: AgentEntry, meta?: { expertId?: string; source?: string }): void;
  handleLaunchDiscover(prompt: string, agent?: AgentEntry): Promise<void>;
  handleStartProject(project: ProjectMeta): Promise<void>;
  handleStartProjectConversation(projectId: string, message?: string): Promise<void>;
  handleSelectKnowledgeFromSearch(entryId: string, url?: string): void;

  refreshModels(): Promise<void>;

  sessionEvents: AgentSessionEvents;
}

export interface ShellKeyboardShortcutsOptions {
  onToggleShortcuts(): void;
  onToggleSearch(): void;
  onToggleSettings(): void;
  onToggleSidebarCollapse?(): void;
}
