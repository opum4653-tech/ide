/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, Suspense, useCallback, useMemo } from "react";
import { AgentToolIcon } from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";
import { assistantWorkspaceSectionFromRoute } from "@ninide/ui-shared";
import { invoke } from "@ninide/platform/electron-api";
import { useRendererContributions } from "@/lib/runtime/rendererPluginRuntime";
import { useSlotComponent } from "@/features/app/slotBridge";
import type { AgentEntry } from "@ninide/shared-types";
import type { ModelOption } from "@ninide/ui-workbench";
import { EXPERTS_ROUTE_LABEL } from "@/lib/navigation/placeholderRoutes";
import type { ProjectMeta } from "@ninide/ui-state/projects-store";

const MemoryPanelLazy = lazy(() => import("@ninide/ui-memory").then((m) => ({ default: m.MemoryPanel })));
const LocalAssistantView = lazy(() => import("@ninide/ui-workbench").then((m) => ({ default: m.LocalAssistantView })));
const AssistantWorkspacePanel = lazy(() => import("@ninide/ui-workbench").then((m) => ({ default: m.AssistantWorkspacePanel })));
const AssistantExtensionPanel = lazy(() => import("@ninide/ui-workbench").then((m) => ({ default: m.AssistantExtensionPanel })));
const ProjectsPanel = lazy(() => import("@ninide/ui-collaboration").then((m) => ({ default: m.ProjectsPanel })));

import { ProjectTemplatesPanel } from "@ninide/ui-home";

const ExpertsPanel = lazy(() => import("@ninide/ui-experts").then((m) => ({ default: m.ExpertsPanel })));
const AutomationPanel = lazy(() => import("@ninide/ui-automation").then((m) => ({ default: m.AutomationPanel })));
const MyFilesPanel = lazy(() => import("@ninide/ui-files").then((m) => ({ default: m.MyFilesPanel })));
const KnowledgeBasePanel = lazy(() => import("@ninide/ui-files").then((m) => ({ default: m.KnowledgeBasePanel })));
const CloudStoragePanel = lazy(() => import("@ninide/ui-files").then((m) => ({ default: m.CloudStoragePanel })));
const DiscoverPanel = lazy(() => import("@ninide/ui-mcp").then((m) => ({ default: m.DiscoverPanel })));
const NotifyChannelsPanel = lazy(() => import("@ninide/ui-mcp").then((m) => ({ default: m.NotifyChannelsPanel })));
const UsageQuotaPanel = lazy(() => import("@ninide/ui-billing").then((m) => ({ default: m.UsageQuotaPanel })));
const PolicySettingsPanel = lazy(() => import("@ninide/ui-settings").then((m) => ({ default: m.PolicySettingsPanel })));
 
const LibraryPage = lazy(() => import("@ninide/ui-library").then((m) => ({ default: m.LibraryPage })));

interface PlaceholderPageProps {
  label: string;
  onPlaceholder?: (label: string) => void;
   
  onNavigate?: (label: string) => void;
   
  onGoHome?: () => void;
   
  onStartWithExpert?: (agent: AgentEntry, meta?: { expertId?: string; source?: string }) => void;
   
  onToast?: (message: string) => void;
   
  cwd?: string;
   
  onSelectWorkspace?: (cwd: string) => void;
   
  sessionId?: string;
   
  onLaunch?: (prompt: string, agent?: AgentEntry) => void;
   
  onSend?: (text: string) => void;

  onSendContent?: (content: Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; data: string; name?: string }>) => void | Promise<void>;
   
  streaming?: boolean;
   
  apiReady?: boolean;
   
  onOpenSettings?: () => void;
   
  modelId?: string;
  autoModelMode?: boolean;
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
   
  onStartProject?: (project: ProjectMeta) => void;
   
  onStartProjectConversation?: (projectId: string, message: string) => void;
}

export function PlaceholderPage(props: PlaceholderPageProps) {
  return (
    <Suspense fallback={<PanelSuspenseFallback label={props.label} />}>
      <PlaceholderPageInner {...props} />
    </Suspense>
  );
}

function PanelSuspenseFallback({ label }: { label: string }) {
  return (
    <div
      className="placeholder-page placeholder-page--panel"
      role="status"
      aria-label={`Loading ${label}`}
      aria-busy="true"
    >
      <div className="placeholder-page__skeleton">
        <Skeleton width="38%" height={18} borderRadius={6} />
        <Skeleton count={5} height={12} borderRadius={4} />
      </div>
    </div>
  );
}

function PlaceholderPageInner({
  label,
  onPlaceholder,
  onNavigate,
  onGoHome,
  onToast,
  cwd,
  onSelectWorkspace,
  sessionId,
  onLaunch,
  onSend,
  onSendContent,
  streaming,
  apiReady,
  onOpenSettings,
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
  onStartProject,
  onStartProjectConversation,
}: PlaceholderPageProps) {
  const assistantSection = assistantWorkspaceSectionFromRoute(label);
  const assistantExtension = useRendererContributions("assistant").find((contribution) => contribution.payload.route === label);

  const ExpertsPanelSlot = useSlotComponent("experts.panel", ExpertsPanel);

  const ProjectsSlot = useSlotComponent("placeholder.projects", ProjectsPanel);
  const MyFilesSlot = useSlotComponent("placeholder.my-files", MyFilesPanel);
  const KnowledgeBaseSlot = useSlotComponent("placeholder.knowledge-base", KnowledgeBasePanel);
  const CloudStorageSlot = useSlotComponent("placeholder.cloud-storage", CloudStoragePanel);
  const DiscoverSlot = useSlotComponent("placeholder.discover", DiscoverPanel);
  const NotifyChannelsSlot = useSlotComponent("placeholder.notify-channels", NotifyChannelsPanel);
  const UsageQuotaSlot = useSlotComponent("placeholder.usage-quota", UsageQuotaPanel);

  const LibrarySlot = useSlotComponent("placeholder.library", LibraryPage);

  const openKnowledgeEntry = useCallback(
    (id: string, url?: string) => {
      if (url) {
        void invoke("shellfs:open-path", { path: url, cwd: null }).catch(() =>
          onToast?.(`Failed to open knowledge entry: ${id}`),
        );
        return;
      }
      onToast?.(`Opened knowledge entry ${id}`);
    },
    [onToast],
  );
   
  if (label === "Memory") {
    return (
      <Suspense fallback={<PanelSuspenseFallback label={label} />}>
        <MemoryPanelLazy cwd={cwd} onToast={onToast} invoke={invoke} />
      </Suspense>
    );
  }

  if (label === "Assistant·Local Assistant") {
    return (
      <AssistantLocalWorkspace
        onNavigate={onNavigate}
        onGoHome={onGoHome}
        onSend={onSend}
        streaming={streaming}
        apiReady={apiReady}
        onOpenSettings={onOpenSettings}
        onPlaceholder={onPlaceholder}
        modelId={modelId}
        autoModelMode={autoModelMode}
        models={models}
        onModelChange={onModelChange}
        onAutoModelModeChange={onAutoModelModeChange}
      />
    );
  }
  if (assistantSection) {
    return (
      <AssistantWorkspacePanel
        section={assistantSection}
        onToast={onToast}
        onNavigate={onNavigate}
        onGoHome={onGoHome}
      />
    );
  }

  if (assistantExtension) {
    return <AssistantExtensionPanel contribution={assistantExtension} onToast={onToast} onGoHome={onGoHome} onNavigate={onNavigate} />;
  }

  if (label === "Assistant") {
    return (
      <AssistantHomePanel
        onNavigate={onNavigate}
        onSend={onSend}
        streaming={streaming}
        apiReady={apiReady}
        onOpenSettings={onOpenSettings}
        onPlaceholder={onPlaceholder}
        modelId={modelId}
        autoModelMode={autoModelMode}
        models={models}
        onModelChange={onModelChange}
        onAutoModelModeChange={onAutoModelModeChange}
      />
    );
  }

  if (label.startsWith("Assistant·")) {
    return (
      <AssistantHomePanel
        onNavigate={onNavigate}
        onSend={onSend}
        streaming={streaming}
        apiReady={apiReady}
        onOpenSettings={onOpenSettings}
        onPlaceholder={onPlaceholder}
        modelId={modelId}
        autoModelMode={autoModelMode}
        models={models}
        onModelChange={onModelChange}
        onAutoModelModeChange={onAutoModelModeChange}
      />
    );
  }

  if (label === "Projects") {
    return (
      <div className="placeholder-page-stack">
        <div className="project-templates-host">
          <ProjectTemplatesPanel />
        </div>
        <ProjectsSlot
          cwd={cwd}
          onSelectWorkspace={onSelectWorkspace}
          onToast={onToast}
          onStartProject={onStartProject}
          onStartProjectConversation={onStartProjectConversation}
          modelId={modelId}
          autoModelMode={autoModelMode}
          models={models}
          onModelChange={onModelChange}
          onAutoModelModeChange={onAutoModelModeChange}
          onNavigate={onNavigate}
        />
      </div>
    );
  }

  if (label === EXPERTS_ROUTE_LABEL || label === "Connectors") {
    return (
      <ExpertsPanelSlot
        onGoHome={onGoHome}
        onToast={onToast}
        sessionId={sessionId}
      />
    );
  }

  if (label === "Automation") {
    return (
      <Suspense fallback={<PanelSuspenseFallback label={label} />}>
        <AutomationPanel onToast={onToast} onNavigate={onNavigate} />
      </Suspense>
    );
  }

  if (label === "Discover") {
    return (
      <DiscoverSlot
        sessionId={sessionId}
        onLaunch={onLaunch}
        onToast={onToast}
      />
    );
  }

  if (label === "More" || label === "Library") {
    return (
      <LibrarySlot
        initialSection="my-files"
        cwd={cwd}
        sessionId={sessionId}
        onToast={onToast}
        onLaunch={onLaunch}
        onOpenKnowledge={openKnowledgeEntry}
      />
    );
  }

  if (label === "Inspiration") {
    return (
      <LibrarySlot
        initialSection="inspiration"
        cwd={cwd}
        sessionId={sessionId}
        onToast={onToast}
        onLaunch={onLaunch}
        onOpenKnowledge={openKnowledgeEntry}
      />
    );
  }

  if (label === "My Files") {
    return <MyFilesSlot cwd={cwd} onToast={onToast} />;
  }

  if (label === "Knowledge Base") {
    return (
      <div className="placeholder-page placeholder-page--panel">
        <KnowledgeBaseSlot onOpen={openKnowledgeEntry} onToast={onToast} />
      </div>
    );
  }

  if (label === "Web Preview") {
    return (
      <div className="placeholder-page placeholder-page--panel">
        <div className="app__right-sidebar-empty">
          <p>NinIDE Browser runs inside the unified Right Sidebar panel.</p>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => window.dispatchEvent(new CustomEvent("ninide:open-right-tool", { detail: { tool: "browser" } }))}
          >
            Open Browser Sidebar
          </button>
        </div>
      </div>
    );
  }

  if (label === "Usage") {
    return (
      <div className="placeholder-page placeholder-page--panel">
        <UsageQuotaSlot />
      </div>
    );
  }

  if (label === "Notifications") {
    return (
      <div className="placeholder-page placeholder-page--panel">
        <NotifyChannelsSlot onToast={onToast} />
      </div>
    );
  }

  if (label === "Policy Settings") {
    return (
      <div className="placeholder-page placeholder-page--panel">
        <PolicySettingsPanel onToast={onToast} />
      </div>
    );
  }

  if (label === "Cloud Storage") {
    return (
      <div className="placeholder-page placeholder-page--panel">
        <CloudStorageSlot onToast={onToast} />
      </div>
    );
  }

  return (
    <div className="placeholder-page">
      <AgentToolIcon size="xl" color="var(--wb-text-tertiary)" />
      <h2 className="placeholder-page__title">{label}</h2>
      <p className="placeholder-page__desc">No feature is configured for this page.</p>
    </div>
  );
}

function AssistantHomePanel({
  onSend,
  streaming,
  apiReady,
  onOpenSettings,
  onPlaceholder,
  modelId,
  models,
  onModelChange,
  autoModelMode,
  onAutoModelModeChange,
}: Pick<PlaceholderPageProps, "onNavigate" | "onSend" | "streaming" | "apiReady" | "onOpenSettings" | "onPlaceholder" | "modelId" | "models" | "onModelChange" | "autoModelMode" | "onAutoModelModeChange">) {
  return (
    <div className="assistant-home">
      <header className="assistant-home__header">
        <div className="assistant-home__header-main">
          <h1>Assistant workspace</h1>
          <p>Manage your local assistant, cross-project collaboration, and agent network.</p>
        </div>
      </header>
      <LocalAssistantView
        onSend={onSend ?? (() => {})}
        streaming={streaming ?? false}
        apiReady={apiReady ?? true}
        onOpenSettings={onOpenSettings}
        onPlaceholder={onPlaceholder}
        modelId={modelId}
        autoModelMode={autoModelMode}
        models={models}
        onModelChange={onModelChange}
        onAutoModelModeChange={onAutoModelModeChange}
      />
    </div>
  );
}

function AssistantLocalWorkspace({
  onSend,
  streaming,
  apiReady,
  onOpenSettings,
  onPlaceholder,
  modelId,
  models,
  onModelChange,
  autoModelMode,
  onAutoModelModeChange,
}: Pick<PlaceholderPageProps, "onNavigate" | "onGoHome" | "onSend" | "streaming" | "apiReady" | "onOpenSettings" | "onPlaceholder" | "modelId" | "models" | "onModelChange" | "autoModelMode" | "onAutoModelModeChange">) {
  return (
    <div className="assistant-workspace assistant-workspace--local">
      <header className="assistant-workspace__header">
        <div className="assistant-workspace__header-main">
          <div><h1>Local Assistant</h1><p>Chat with your personal assistant, start local tasks, or open the collaboration workspace.</p></div>
        </div>
      </header>
      <LocalAssistantView
        onSend={onSend ?? (() => {})}
        streaming={streaming ?? false}
        apiReady={apiReady ?? true}
        showHeader={false}
        onOpenSettings={onOpenSettings}
        onPlaceholder={onPlaceholder}
        modelId={modelId}
        autoModelMode={autoModelMode}
        models={models}
        onModelChange={onModelChange}
        onAutoModelModeChange={onAutoModelModeChange}
      />
    </div>
  );
}
