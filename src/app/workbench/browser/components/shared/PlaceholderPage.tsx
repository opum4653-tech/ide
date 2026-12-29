/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, Suspense, useCallback, useMemo } from "react";
import { AgentToolIcon } from "@app/primitives/icons";
import { SkeletonCardGrid, SkeletonShapeBlock, WorkbenchWatermark } from "@app/primitives";
import { assistantWorkspaceSectionFromRoute } from "@app/shared";
import { invoke } from "@app/platform/electronApi";
import { product } from "@app/product";
import { useRendererContributions } from "@/lib/runtime/rendererPluginRuntime";
import { useSlotComponent } from "@/app/slotBridge";
import type { AgentEntry } from "@app/sharedTypes";
import type { ModelOption } from "@app/workbench";
import type { ProjectMeta } from "@app/state/projectsStore";
import type { SendContentPart } from "@app/conversation";

const MemoryPanelLazy = lazy(() => import("@app/memory").then((m) => ({ default: m.MemoryPanel })));
const LocalAssistantView = lazy(() => import("@app/workbench").then((m) => ({ default: m.LocalAssistantView })));
const AssistantWorkspacePanel = lazy(() => import("@app/workbench").then((m) => ({ default: m.AssistantWorkspacePanel })));
const AssistantExtensionPanel = lazy(() => import("@app/workbench").then((m) => ({ default: m.AssistantExtensionPanel })));
const ProjectsPanel = lazy(() => import("@app/collaboration").then((m) => ({ default: m.ProjectsPanel })));

import { ProjectTemplatesPanel } from "@app/home";

const MyFilesPanel = lazy(() => import("@app/files").then((m) => ({ default: m.MyFilesPanel })));
const KnowledgeBasePanel = lazy(() => import("@app/files").then((m) => ({ default: m.KnowledgeBasePanel })));
const CloudStoragePanel = lazy(() => import("@app/files").then((m) => ({ default: m.CloudStoragePanel })));
const DiscoverPanel = lazy(() => import("@app/mcp").then((m) => ({ default: m.DiscoverPanel })));
const CustomizePageLazy = lazy(() => import("@app/mcp").then((m) => ({ default: m.CustomizePage })));
const NotifyChannelsPanel = lazy(() => import("@app/mcp").then((m) => ({ default: m.NotifyChannelsPanel })));
const UsageQuotaPanel = lazy(() => import("@app/billing").then((m) => ({ default: m.UsageQuotaPanel })));
const PolicySettingsPanel = lazy(() => import("@app/settings").then((m) => ({ default: m.PolicySettingsPanel })));
 
const LibraryPage = lazy(() => import("@app/library").then((m) => ({ default: m.LibraryPage })));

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

  onSendContent?: (content: SendContentPart[]) => void | Promise<void>;
   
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
  let content: React.ReactNode;
  let wide = true;
  if (label === "Library") {
    content = <SkeletonCardGrid variant="media" columns="masonry" count={6} label={`Loading ${label}`} />;
  } else if (label === "Inspiration") {
    content = <SkeletonShapeBlock shape="accordion-list" count={5} />;
  } else if (label === "Projects") {
    content = <SkeletonCardGrid variant="project" columns={2} count={4} label={`Loading ${label}`} />;
  } else if (label === "Customize") {
    content = <SkeletonCardGrid variant="catalog" columns={2} count={6} label={`Loading ${label}`} />;
  } else if (label === "My Files" || label === "Cloud Storage") {
    content = <SkeletonShapeBlock shape="table-row" count={6} />;
  } else if (label === "Memory" || label === "Knowledge Base" || label === "Notifications") {
    wide = false;
    content = <SkeletonShapeBlock shape="entry-list" count={5} />;
  } else {
    wide = false;
    content = <SkeletonShapeBlock shape="settings-rows" count={4} />;
  }
  return (
    <div
      className="placeholder-page placeholder-page--panel"
      role="status"
      aria-label={`Loading ${label}`}
      aria-busy="true"
    >
      <div className={wide ? "placeholder-page__skeleton placeholder-page__skeleton--wide" : "placeholder-page__skeleton"}>
        {content}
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

  const ProjectsSlot = useSlotComponent("placeholder.projects", ProjectsPanel);
  const MyFilesSlot = useSlotComponent("placeholder.my-files", MyFilesPanel);
  const KnowledgeBaseSlot = useSlotComponent("placeholder.knowledge-base", KnowledgeBasePanel);
  const CloudStorageSlot = useSlotComponent("placeholder.cloud-storage", CloudStoragePanel);
  const DiscoverSlot = useSlotComponent("placeholder.discover", DiscoverPanel);
  const CustomizeSlot = useSlotComponent("placeholder.customize", CustomizePageLazy);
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
        onSendContent={onSendContent}
        onToast={onToast}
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
        onSendContent={onSendContent}
        onToast={onToast}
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
        onSendContent={onSendContent}
        onToast={onToast}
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

  if (label === "Customize") {
    return (
      <CustomizeSlot
        sessionId={sessionId}
        onToast={onToast}
      />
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

  if (label === "Library") {
    return (
      <LibrarySlot
        initialSection="media"
        cwd={cwd}
        sessionId={sessionId}
        onToast={onToast}
        onLaunch={onLaunch}
        onOpenKnowledge={openKnowledgeEntry}
      />
    );
  }

  if (label === "More") {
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
        <WorkbenchWatermark
          surface="panel"
          subtitle={`${product.nameShort} Browser runs inside the unified Right Sidebar panel.`}
          action={
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => window.dispatchEvent(new CustomEvent("app:open-right-tool", { detail: { tool: "browser" } }))}
            >
              Open Browser Sidebar
            </button>
          }
        />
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
  onSendContent,
  onToast,
  streaming,
  apiReady,
  onOpenSettings,
  onPlaceholder,
  modelId,
  models,
  onModelChange,
  autoModelMode,
  onAutoModelModeChange,
}: Pick<PlaceholderPageProps, "onNavigate" | "onSend" | "onSendContent" | "onToast" | "streaming" | "apiReady" | "onOpenSettings" | "onPlaceholder" | "modelId" | "models" | "onModelChange" | "autoModelMode" | "onAutoModelModeChange">) {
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
        onSendContent={onSendContent}
        onToast={onToast}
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
  onSendContent,
  onToast,
  streaming,
  apiReady,
  onOpenSettings,
  onPlaceholder,
  modelId,
  models,
  onModelChange,
  autoModelMode,
  onAutoModelModeChange,
}: Pick<PlaceholderPageProps, "onNavigate" | "onGoHome" | "onSend" | "onSendContent" | "onToast" | "streaming" | "apiReady" | "onOpenSettings" | "onPlaceholder" | "modelId" | "models" | "onModelChange" | "autoModelMode" | "onAutoModelModeChange">) {
  return (
    <div className="assistant-workspace assistant-workspace--local">
      <header className="assistant-workspace__header">
        <div className="assistant-workspace__header-main">
          <div><h1>Local Assistant</h1><p>Chat with your personal assistant, start local tasks, or open the collaboration workspace.</p></div>
        </div>
      </header>
      <LocalAssistantView
        onSend={onSend ?? (() => {})}
        onSendContent={onSendContent}
        onToast={onToast}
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
