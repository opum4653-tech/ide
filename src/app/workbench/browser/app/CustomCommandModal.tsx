/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Select } from "@app/ui-primitives";
import { ModalShell } from "@app/ui-dialogs";
import { localize } from "@app/nls";
import { invoke } from "@app/platform/electron-api";
import { product } from "@app/product";

export function CustomCommandModal({
  open,
  cwd,
  initialName = "",
  onClose,
  onSaved,
}: {
  open: boolean;
  cwd?: string;
  initialName?: string;
  onClose: () => void;
  onSaved?: (name: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState("");
  const [template, setTemplate] = useState("");
  const [scope, setScope] = useState<"project" | "global">(cwd ? "project" : "global");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initialName.replace(/^\/+/, ""));
    setDescription("");
    setTemplate("");
    setScope(cwd ? "project" : "global");
    setError(null);
  }, [open, initialName, cwd]);

  const handleSave = async () => {
    if (!name.trim() || !template.trim()) {
      setError("Command name and prompt template are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await invoke("commands:save-custom", {
        cwd,
        scope,
        name: name.trim(),
        description: description.trim() || undefined,
        template: template.trim(),
      });
      window.dispatchEvent(new CustomEvent("app:custom-commands-changed"));
      onSaved?.(name.trim());
      onClose();
    } catch (err) {
      setError(String(err).replace(/^Error:\s*/, ""));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} size="md" ariaLabel="Create custom slash command">
      <div className="monaco-dialog-box" data-testid="custom-command-dialog">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onClose}
            disabled={saving}
            aria-label={localize("common.close", "Close")}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 className="dialog-message">New Custom /Command</h2>
            <div className="custom-cmd-form" style={{ marginTop: 12 }}>
              <label className="custom-cmd-field">
                <span>Command Name (without /)</span>
                <input
                  type="text"
                  className="request-modal__input"
                  placeholder="e.g. review-diff"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="custom-cmd-field">
                <span>Description</span>
                <input
                  type="text"
                  className="request-modal__input"
                  placeholder="Review staged changes and inspect edge cases"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              {cwd && (
                <div className="custom-cmd-field">
                  <span>Scope</span>
                  <Select
                    aria-label="Scope"
                    className="right-panel-input"
                    align="left"
                    value={scope}
                    onValueChange={(val) => setScope(val === "project" ? "project" : "global")}
                  >
                    <option value="project">{`Project (${product.dataFolderName}/commands)`}</option>
                    <option value="global">{`Global (~/${product.dataFolderName}/commands)`}</option>
                  </Select>
                </div>
              )}
              <label className="custom-cmd-field">
                <span>Prompt Template</span>
                <textarea
                  className="request-modal__input request-modal__input--multiline"
                  rows={5}
                  placeholder="Inspect current changes carefully for bugs, edge cases, and missing tests..."
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                />
              </label>
              {error && <div className="custom-cmd-error">{error}</div>}
            </div>
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? "Saving…" : "Save Command"}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
