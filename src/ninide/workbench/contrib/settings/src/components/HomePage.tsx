/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Composer } from "@ninide/ui-conversation";
import { RendererSlotView, type ModelOption, type ThinkingLevel } from "@ninide/ui-workbench";
import type { AgentEntry } from "@ninide/shared-types";
import type { HomeModeId } from "@ninide/ui-shared";
import logoMarkUrl from "@/assets/ninideLogo.svg";
import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";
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
}) {
  const {
    mode,
    homeDraft,
    draftKey,
    externalText,
    externalTextNonce,
    pendingExpert,
    handleModeSelect,
    handleDraftChange,
  } = useHomePageController(onSelectMode);

  const workspaceHeroSlots = useRendererSlot("conversation.hero.workspace");
  const brandHeroSlots = useRendererSlot("conversation.hero.brand.mark");
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(() => {
    try {
      const saved = window.localStorage.getItem("ninide.thinkingLevel");
      if (saved === "off" || saved === "minimal" || saved === "low" || saved === "medium" || saved === "high" || saved === "xhigh") {
        return saved;
      }
    } catch {}
    return "medium";
  });
  const handleThinkingChange = (next: ThinkingLevel) => {
    setThinkingLevel(next);
    try {
      window.localStorage.setItem("ninide.thinkingLevel", next);
    } catch {}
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
            <img className="home__brand-mark" src={logoMarkUrl} alt="" aria-hidden="true" />
            <h1 className="home__title">
              <span className="home__title-brand">NinIDE</span>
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
            onSend={onSend}
            onCancel={() => {}}
            apiReady={apiReady}
            onOpenSettings={onOpenSettings}
            onPlaceholder={onPlaceholder}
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
        </section>
      </div>
    </div>
  );
}
