/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Composer, type SendContentPart } from "@app/conversation";
import { SettingsIcon } from "@app/primitives/icons";
import type { ModelOption } from "@app/workbench";
import { useSessionsStore, ASSISTANT_DRAFT_KEY } from "@/stores/sessionsStore";
import { product } from "@app/product";

export function LocalAssistantView({
  onSend,
  onSendContent,
  onToast,
  streaming,
  apiReady,
  showHeader = true,
  onOpenSettings,
  onPlaceholder,
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
}: {
  onSend: (text: string) => void;
  onSendContent?: (content: SendContentPart[]) => void | Promise<void>;
  onToast?: (msg: string) => void;
  streaming: boolean;
  apiReady: boolean;
  showHeader?: boolean;
  onOpenSettings?: () => void;
  onPlaceholder?: (label: string) => void;
   
  modelId?: string;
  autoModelMode?: boolean;
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
}) {
   
  const draft = useSessionsStore((s) => s.drafts[ASSISTANT_DRAFT_KEY] ?? "");
  const setDraft = useSessionsStore((s) => s.setDraft);
  return (
    <div className="local-assistant">
      {showHeader && (
        <header className="local-assistant__header" data-app-drag>
          <h1 className="local-assistant__title">Local Assistant</h1>
          <button
            type="button"
            className="local-assistant__settings"
            onClick={() => onPlaceholder?.("Local Assistant settings")}
            aria-label="Local Assistant settings"
            title="Local Assistant settings"
          >
            <SettingsIcon size="sm" />
          </button>
        </header>
      )}

      <div className="local-assistant__body">
        <div className="local-assistant__welcome">
          <h2>What would you like to work on?</h2>
          <p>Describe a task below. You can ask questions, explore your project, or get help with your code.</p>
        </div>
      </div>

      <div className="local-assistant__footer">
        <Composer
          streaming={streaming}
          onSend={onSend}
          onSendContent={onSendContent}
          onToast={onToast}
          onCancel={() => {}}
          apiReady={apiReady}
          onOpenSettings={onOpenSettings}
          onPlaceholder={onPlaceholder}
          modelId={modelId}
          autoModelMode={autoModelMode}
          models={models}
          onModelChange={onModelChange}
          onAutoModelModeChange={onAutoModelModeChange}
          placeholder={`Ask ${product.nameShort}`}
          draft={draft}
          draftKey={ASSISTANT_DRAFT_KEY}
          onDraftChange={(t) => setDraft(ASSISTANT_DRAFT_KEY, t)}
        />
      </div>
    </div>
  );
}
