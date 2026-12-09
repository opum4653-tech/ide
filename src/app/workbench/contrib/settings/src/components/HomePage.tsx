/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ArrowUpRight, Compass, ShieldCheck, Sparkles, Wrench } from "lucide-react";
import { Composer } from "@app/ui-conversation";
import { RendererSlotView, type ModelOption, type ThinkingLevel } from "@app/ui-workbench";
import type { AgentEntry } from "@app/shared-types";
import type { HomeModeId } from "@app/ui-shared";
import logoMarkUrl from "@/assets/appLogo.svg";
import { product } from "@app/product";
import {
  agentsDefaultsGet,
  agentsDefaultsSave,
  onDefaultsChanged,
  onThinkingLevelUpdate,
  permissionModeSet,
  type WorkspaceInfo,
} from "@app/ui-contract/pi-client";
import { useRendererSlot } from "@/lib/runtime/rendererPluginRuntime";
import { useHomePageController } from "../controller/homeController";

export function HomePage({
  onSend,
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
    suggestions,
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
          {suggestions.length > 0 && (
            <div className="home__suggestions" data-testid="home-dynamic-suggestions">
              {suggestions.map((item) => {
                const Icon =
                  item.kind === "security"
                    ? ShieldCheck
                    : item.kind === "debug"
                      ? Wrench
                      : item.kind === "task"
                        ? Sparkles
                        : Compass;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="home__suggestion-btn"
                    onClick={() => fillComposer(item.prompt)}
                  >
                    <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
                    <span>{item.label}</span>
                    <ArrowUpRight size={13} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
