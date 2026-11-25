import { useCallback, useEffect, useRef, useState } from "react";
import { Composer } from "@ninide/ui-conversation";
import type { ModelOption } from "@ninide/ui-workbench";
import logoMarkUrl from "@/assets/ninide-logo.svg";
import type { WorkspaceInfo } from "@/lib/agent/pi-client";
import type { AgentEntry } from "@ninide/shared-types";
import { useSessionsStore, HOME_DRAFT_KEY } from "@/stores/sessions-store";
import { useRendererSlot } from "@/lib/runtime/renderer-plugin-runtime";
import { RendererSlotView } from "@ninide/ui-workbench";
import { usePendingExpertStore } from "@/stores/pending-expert-store";
import { getMode, type HomeModeId } from "@ninide/ui-shared";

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
  const [modeId, setModeId] = useState<HomeModeId>("working");
  const [externalText, setExternalText] = useState("");
  const [externalTextNonce, setExternalTextNonce] = useState(0);
  const homeDraft = useSessionsStore((s) => s.drafts[HOME_DRAFT_KEY] ?? "");
  const setDraft = useSessionsStore((s) => s.setDraft);
  const workspaceHeroSlots = useRendererSlot("conversation.hero.workspace");
  const brandHeroSlots = useRendererSlot("conversation.hero.brand.mark");
  const pendingExpert = usePendingExpertStore((s) => s.expert);
  const pendingHandledRef = useRef<string | null>(null);

  const fillComposer = useCallback((text: string) => {
    setExternalText(text);
    setExternalTextNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!pendingExpert || pendingHandledRef.current === pendingExpert.expertId) return;
    pendingHandledRef.current = pendingExpert.expertId;
    if (pendingExpert.quickPrompt) fillComposer(pendingExpert.quickPrompt);
  }, [pendingExpert, fillComposer]);

  const mode = getMode(modeId);
  const handleModeSelect = useCallback(
    (id: string) => {
      const nextMode = id as HomeModeId;
      setModeId(nextMode);
      onSelectMode?.(nextMode);
    },
    [onSelectMode],
  );

  return (
    <div className="home">
      <div className="home__inner">
        <div className="home__hero">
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

        <section className="home__composer-area" aria-label="Conversation">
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
            cwd={cwd}
            workspaces={workspaces}
            onSelectWorkspace={onSelectWorkspace}
            draft={homeDraft}
            draftKey={HOME_DRAFT_KEY}
            onDraftChange={(text) => setDraft(HOME_DRAFT_KEY, text)}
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
