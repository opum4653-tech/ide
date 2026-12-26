/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ArrowUpRight, FolderGit2, Layers, Sparkles, Terminal } from "lucide-react";
import { Composer, type SendContentPart } from "@app/conversation";
import { RendererSlotView, type ModelOption, type ThinkingLevel } from "@app/workbench";
import type { AgentEntry } from "@app/sharedTypes";
import type { HomeModeId } from "@app/shared";
import logoMarkUrl from "@/assets/appLogo.svg";
import { product } from "@app/product";
import {
  agentsDefaultsGet,
  agentsDefaultsSave,
  onDefaultsChanged,
  onThinkingLevelUpdate,
  permissionModeSet,
  type WorkspaceInfo,
} from "@app/contract/ninsorAgentClient";
import { useRendererSlot } from "@/lib/runtime/rendererPluginRuntime";
import { useHomePageController } from "../controller/homeController";
import { HandoffModal } from "./HandoffModal";

export function HomePage({
  onSend,
  onSendContent,
  onToast,
  streaming,
  apiReady,
  onOpenSettings,
  onPlaceholder,
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
  cwd,
  workspaces,
  onSelectWorkspace,
  onSelectMode,
  onSelectExpert,
  onNavigateConnectors,
  draftKey: draftKeyProp,
}: {
  onSend: (text: string) => void;
  onSendContent?: (content: SendContentPart[]) => void | Promise<void>;
  onToast?: (msg: string) => void;
  streaming: boolean;
  apiReady: boolean;
  onOpenSettings: () => void;
  onPlaceholder: (label: string) => void;
  modelId?: string;
  autoModelMode?: boolean;
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
  cwd?: string;
  workspaces?: WorkspaceInfo[];
  onSelectWorkspace?: (cwd: string) => void;
  onSelectMode?: (modeId: HomeModeId) => void;
  onSelectExpert?: (agent: AgentEntry) => void;
  onNavigateConnectors?: () => void;
  draftKey?: string;
}) {
  const {
    mode,
    interactionMode,
    handoffs,
    selectedHandoff,
    setSelectedHandoff,
    fillComposer,
    homeDraft,
    draftKey,
    externalText,
    externalTextNonce,
    pendingExpert,
    handleModeSelect,
    handleDraftChange,
  } = useHomePageController(onSelectMode, cwd, draftKeyProp);

  const handleHomeSend = (text: string) => {
    if (interactionMode === "task") {
      void permissionModeSet("agent").catch(() => undefined);
    }
    onSend(text);
  };
  const handleHomeSendContent = (content: SendContentPart[]) => {
    if (interactionMode === "task") {
      void permissionModeSet("agent").catch(() => undefined);
    }
    if (onSendContent) return onSendContent(content);
    const textPart = content.find((part) => part.type === "text");
    onSend(textPart?.text ?? "");
  };
  void fillComposer;

  const workspaceHeroSlots = useRendererSlot("conversation.hero.workspace");
  const brandHeroSlots = useRendererSlot("conversation.hero.brand.mark");
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(() => {
    try {
      const saved = window.localStorage.getItem("app.thinkingLevel");
      if (saved === "off" || saved === "minimal" || saved === "low" || saved === "medium" || saved === "high" || saved === "xhigh") {
        return saved;
      }
    } catch {}
    return "medium";
  });
  useEffect(() => {
    let active = true;
    void agentsDefaultsGet()
      .then((defaults) => {
        if (active && defaults.defaultThinkingLevel) {
          setThinkingLevel(defaults.defaultThinkingLevel);
          try { window.localStorage.setItem("app.thinkingLevel", defaults.defaultThinkingLevel); } catch {}
        }
      })
      .catch(() => undefined);
    let unlisten: (() => void) | undefined;
    let unlistenThinking: (() => void) | undefined;
    void onDefaultsChanged((defaults) => {
      if (active && defaults.defaultThinkingLevel) {
        setThinkingLevel(defaults.defaultThinkingLevel);
      }
    }).then((fn) => { unlisten = fn; }).catch(() => undefined);
    void onThinkingLevelUpdate((payload) => {
      if (!active || !payload?.level) return;
      const lv = payload.level as ThinkingLevel;
      setThinkingLevel(lv);
      try { window.localStorage.setItem("app.thinkingLevel", lv); } catch {}
    }).then((fn) => { unlistenThinking = fn; }).catch(() => undefined);
    return () => {
      active = false;
      unlisten?.();
      unlistenThinking?.();
    };
  }, []);
  const handleThinkingChange = (next: ThinkingLevel) => {
    setThinkingLevel(next);
    try {
      window.localStorage.setItem("app.thinkingLevel", next);
    } catch {}
    void agentsDefaultsGet()
      .then((current) => agentsDefaultsSave({ ...current, defaultThinkingLevel: next }))
      .catch(() => undefined);
  };

  return (
    <div className="home">
      <div className="home__inner">
        <div className="home__hero" data-testid="home-hero">
          <header className="home__header">
            {brandHeroSlots.map((entry) => (
              <RendererSlotView
                key={String(entry.options.id ?? entry.options.name)}
                entry={entry}
                className="home__brand-plugin"
              />
            ))}
            <img className="home__brand-mark" src={logoMarkUrl} alt="" aria-hidden="true" draggable={false} />
            <h1 className="home__title">
              <span className="home__title-brand">{product.nameShort}</span>
              <span className="home__title-sep" aria-hidden="true">,</span>
              <span className="home__title-greet">Your AI Assistant</span>
            </h1>
            <p className="home__subtitle" aria-live="polite">
              {mode.subtitle}
            </p>
          </header>
          {workspaceHeroSlots.map((entry) => (
            <RendererSlotView
              key={String(entry.options.id ?? entry.options.name)}
              entry={entry}
              className="home__workspace-plugin"
            />
          ))}
        </div>

        <section
          className="home__composer-area"
          aria-label="Conversation"
          data-testid="home-composer-area"
        >
          <Composer
            streaming={streaming}
            onSend={handleHomeSend}
            onSendContent={handleHomeSendContent}
            onToast={onToast}
            onCancel={() => {}}
            apiReady={apiReady}
            onOpenSettings={onOpenSettings}
            onPlaceholder={onPlaceholder}
            placeholder={
              interactionMode === "task"
                ? "Describe a task"
                : undefined
            }
            externalText={externalText}
            externalTextNonce={externalTextNonce}
            modelId={modelId}
            autoModelMode={autoModelMode}
            models={models}
            onModelChange={onModelChange}
            onAutoModelModeChange={onAutoModelModeChange}
            thinkingLevel={thinkingLevel}
            onThinkingChange={handleThinkingChange}
            cwd={cwd}
            workspaces={workspaces}
            onSelectWorkspace={onSelectWorkspace}
            draft={homeDraft}
            draftKey={draftKey}
            onDraftChange={handleDraftChange}
            onSelectMode={handleModeSelect}
            onSelectExpert={onSelectExpert}
            onNavigateConnectors={onNavigateConnectors}
            activeExpertName={pendingExpert?.name}
            activeExpertAvatar={pendingExpert?.avatarLocal}
          />
          {handoffs.length > 0 && (
            <div className="home__suggestions" data-testid="home-external-handoffs">
              {handoffs.map((item) => {
                const Icon =
                  item.source === "claude"
                    ? Terminal
                    : item.source === "cursor"
                      ? Layers
                      : item.source === "antigravity"
                        ? Sparkles
                        : FolderGit2;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="home__suggestion-btn"
                    onClick={() => setSelectedHandoff(item.handoff)}
                  >
                    <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span className="home__suggestion-label">{item.label}</span>
                    <span className="home__suggestion-detail">{item.detail}</span>
                    <ArrowUpRight size={13} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
      <HandoffModal
        handoff={selectedHandoff}
        onClose={() => setSelectedHandoff(null)}
        onError={(msg) => onPlaceholder(msg)}
        onCompleted={async (result) => {
          setSelectedHandoff(null);
          if (result.cwd && onSelectWorkspace) {
            await Promise.resolve(onSelectWorkspace(result.cwd));
          }
          handleHomeSend(result.initialPrompt);
        }}
      />
    </div>
  );
}
