/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { ModalBody, ModalFooter, ModalHead, ModalShell } from "@ninide/ui-dialogs";
import { invoke } from "@ninide/platform/electron-api";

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
      window.dispatchEvent(new CustomEvent("ninide:custom-commands-changed"));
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
      <ModalHead
        title="New Custom /Command"
        eyebrow="Markdown Prompt Workflow"
        onClose={onClose}
      />
      <ModalBody>
        <div className="custom-cmd-form">
          <label className="custom-cmd-field">
            <span>Command Name (without /)</span>
            <input
              type="text"
              className="right-panel-input"
              placeholder="e.g. review-diff"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="custom-cmd-field">
            <span>Description</span>
            <input
              type="text"
              className="right-panel-input"
              placeholder="Review staged changes and inspect edge cases"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          {cwd && (
            <label className="custom-cmd-field">
              <span>Scope</span>
              <select
                className="right-panel-input"
                value={scope}
                onChange={(e) => setScope(e.target.value === "project" ? "project" : "global")}
              >
                <option value="project">Project (.ninide/commands)</option>
                <option value="global">Global (~/.ninide/commands)</option>
              </select>
            </label>
          )}
          <label className="custom-cmd-field">
            <span>Prompt Template</span>
            <textarea
              className="right-panel-input custom-cmd-textarea"
              rows={5}
              placeholder="Inspect current changes carefully for bugs, edge cases, and missing tests..."
              value={template}
              onChange={(e) => setTemplate(e.target.value)}
            />
          </label>
          {error && <div className="custom-cmd-error">{error}</div>}
        </div>
      </ModalBody>
      <ModalFooter>
        <div className="custom-cmd-footer-actions">
          <button type="button" className="right-panel-btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="right-panel-btn right-panel-btn--primary"
            onClick={() => void handleSave()}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save Command"}
          </button>
        </div>
      </ModalFooter>
    </ModalShell>
  );
}
