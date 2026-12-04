/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useId, useState } from "react";
import { X } from "lucide-react";
import type { ModelEntry } from "@ninide/ui-contract/pi-client";

export function ModelEditorModal({
  providerId,
  original,
  initialName,
  initialContextWindow,
  initialReasoning,
  onCancel,
  onSave,
}: {
  providerId: string;
  original?: ModelEntry;
  initialName: string;
  initialContextWindow: string;
  initialReasoning: boolean;
  onCancel: () => void;
  onSave: (modelId: string, name: string, contextWindow: string, reasoning: boolean, original?: ModelEntry) => void;
}) {
  const [modelId, setModelId] = useState(original?.modelId ?? "");
  const [name, setName] = useState(initialName);
  const [contextWindow, setContextWindow] = useState(initialContextWindow);
  const [reasoning, setReasoning] = useState(initialReasoning);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();

  const canSave = modelId.trim().length > 0;

  const handleSaveClick = () => {
    setError(null);
    if (!canSave) {
      setError("Please enter a Model ID.");
      return;
    }
    onSave(
      modelId.trim(),
      name,
      contextWindow,
      reasoning,
      original ? { ...original, modelId: modelId.trim() } : undefined,
    );
  };

  return (
    <div className="models-settings-panel__editor-overlay" role="dialog" aria-modal="true">
      <div className="models-settings-panel__editor models-settings-panel__editor--narrow">
        <header className="models-settings-panel__editor-header">
          <div className="models-settings-panel__editor-title-group">
            <div className="models-settings-panel__editor-title">
              {original ? "Edit Model" : "Add Model"}
            </div>
            <div className="models-settings-panel__editor-note">Provider: {providerId}</div>
          </div>
          <button
            className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
            onClick={onCancel}
            aria-label="Close"
            type="button"
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </header>

        <div className="models-settings-panel__editor-body">
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-model-id`}>Model ID</label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-model-id`}
                className="models-settings-panel__input"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder="e.g. gpt-4o, claude-sonnet-4-5, deepseek-chat"
                disabled={!!original}
              />
            </div>
          </div>
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-model-name`}>Display Name (optional)</label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-model-name`}
                className="models-settings-panel__input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. My GPT-4o"
              />
            </div>
          </div>
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-model-ctx`}>
              Context Window (tokens, optional, overrides provider)
            </label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-model-ctx`}
                className="models-settings-panel__input"
                type="number"
                min={1}
                value={contextWindow}
                onChange={(e) => setContextWindow(e.target.value)}
                placeholder="e.g. 128000 (leave blank for default)"
              />
            </div>
          </div>
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__checkbox-row">
              <input
                type="checkbox"
                checked={reasoning}
                onChange={(e) => setReasoning(e.target.checked)}
              />
              <span>
                Enable Reasoning / Extended Thinking
                <span className="models-settings-panel__hint">
                  (Enables thinking controls and stream reasoning, e.g. Claude, DeepSeek-R1)
                </span>
              </span>
            </label>
          </div>
          {error && <div className="models-settings-panel__editor-error">{error}</div>}
        </div>

        <footer className="models-settings-panel__editor-footer">
          <button
            className="cb-button cb-button--secondary cb-button--medium models-settings-panel__editor-cancel"
            onClick={onCancel}
            type="button"
          >
            <span className="cb-button__content">Cancel</span>
          </button>
          <button
            className="cb-button cb-button--primary cb-button--medium models-settings-panel__editor-save"
            onClick={handleSaveClick}
            disabled={!canSave}
            type="button"
          >
            <span className="cb-button__content">Save</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
