/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { ModalShell } from "@app/dialogs";
import { Button, Select, Switch } from "@app/primitives";
import { product } from "@app/product";
import {
  agentRuntimeConfigUpdate,
  flattenModels,
  providersList,
  useAgentRuntimeConfig,
  workspaceIgnoreFiles,
  workspaceIgnoreRead,
  workspaceIgnoreTest,
  workspaceIgnoreWrite,
  type AgentRuntimeConfigPatch,
  type ModelOptionRow,
} from "@app/contract/ninsorAgentClient";
import { setToast } from "@app/state/toastStore";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { useWorkspaceTabsStore } from "@app/editor/workspaceTabsController";

export function CodeIntelligencePage() {
  const config = useAgentRuntimeConfig();
  const previewEditorsEnabled = useWorkspaceTabsStore((s) => s.previewEditorsEnabled);
  const groupLocked = useWorkspaceTabsStore((s) => s.groupLocked);
  const setPreviewEditorsEnabled = useWorkspaceTabsStore((s) => s.setPreviewEditorsEnabled);
  const setGroupLocked = useWorkspaceTabsStore((s) => s.setGroupLocked);
  const [models, setModels] = useState<ModelOptionRow[]>([]);
  const [ignoreModalOpen, setIgnoreModalOpen] = useState(false);
  const [ignorePath, setIgnorePath] = useState("");
  const [ignoreContent, setIgnoreContent] = useState("");
  const [filesModalOpen, setFilesModalOpen] = useState(false);
  const [indexedFiles, setIndexedFiles] = useState<{ included: string[]; excluded: string[] } | null>(null);
  const [testPathInput, setTestPathInput] = useState(".env.local");
  const [testResult, setTestResult] = useState<string | null>(null);
  const [newPattern, setNewPattern] = useState("");
  const providersVersion = useLiveStatusStore((s) => s.providersVersion);

  useEffect(() => {
    void providersList()
      .then((list) => setModels(flattenModels(list)))
      .catch(() => undefined);
  }, [providersVersion]);

  const update = (patch: AgentRuntimeConfigPatch) => {
    void agentRuntimeConfigUpdate(patch).catch((err) => {
      setToast(err instanceof Error ? err.message : "Failed to save code intelligence settings");
    });
  };

  const openIgnoreEditor = async () => {
    try {
      const res = await workspaceIgnoreRead();
      setIgnorePath(res.path);
      setIgnoreContent(res.content);
      setIgnoreModalOpen(true);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Open a workspace folder first to edit .appignore");
    }
  };

  const saveIgnoreFile = async () => {
    try {
      await workspaceIgnoreWrite(ignoreContent);
      setIgnoreModalOpen(false);
      setToast("Saved .appignore rules.");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to save .appignore");
    }
  };

  const openIncludedFiles = async () => {
    try {
      const res = await workspaceIgnoreFiles(300);
      setIndexedFiles({ included: res.included, excluded: res.excluded });
      setFilesModalOpen(true);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Open a workspace folder first to inspect indexed files");
    }
  };

  const runIgnoreRuleTest = async () => {
    if (!testPathInput.trim()) return;
    try {
      const res = await workspaceIgnoreTest(testPathInput.trim());
      setTestResult(`${res.ignored ? "IGNORED" : "INCLUDED"} — ${res.reason}`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Open a workspace folder first to test ignore rules");
    }
  };

  const addCustomPattern = () => {
    const trimmed = newPattern.trim();
    if (!trimmed) return;
    if (!config.customSecretPatterns.includes(trimmed)) {
      update({ customSecretPatterns: [...config.customSecretPatterns, trimmed] });
    }
    setNewPattern("");
  };

  return (
    <div className="settings-section" data-testid="settings-page-code">
      <h2 className="settings-section__title">Code Intelligence & Indexing</h2>
      <p className="settings-section__desc">
        Manage editor preview behavior, workspace indexing, symbol maps, and secret redaction filters.
      </p>

      <h3 className="settings-group-heading">Editors</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Enable Preview Editors</div>
            <div className="settings-group__desc">
              Reuse a single preview tab when browsing files until edited or pinned
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={previewEditorsEnabled}
              aria-label="Enable Preview Editors"
              data-testid="settings-preview-editors"
              onCheckedChange={(checked) => setPreviewEditorsEnabled(checked)}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Lock Editor Group</div>
            <div className="settings-group__desc">
              Prevent newly opened files and diffs from replacing tabs in this editor group
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={groupLocked}
              aria-label="Lock Editor Group"
              data-testid="settings-lock-editor-group"
              onCheckedChange={(checked) => setGroupLocked(checked)}
            />
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">{`${product.nameShort} Tab`}</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">{`${product.nameShort} Tab Autocomplete`}</div>
            <div className="settings-group__desc">
              Context-aware inline ghost-text completions powered by the active provider
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.tabEnabled}
              aria-label={`${product.nameShort} Tab Autocomplete`}
              onCheckedChange={(checked) => update({ tabEnabled: checked })}
            />
          </div>
        </div>

        {config.tabEnabled && (
          <>
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Trigger Delay</div>
                <div className="settings-group__desc">Debounce delay in milliseconds before requesting inline suggestions</div>
              </div>
              <div className="settings-group__control">
                <Select
                  aria-label="Tab Trigger Delay"
                  className="settings-select"
                  value={String(config.tabDelayMs)}
                  onValueChange={(val) => update({ tabDelayMs: Number(val) || 120 })}
                >
                  <option value="50">50 ms</option>
                  <option value="120">120 ms</option>
                  <option value="250">250 ms</option>
                  <option value="500">500 ms</option>
                </Select>
              </div>
            </div>

            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Tab Completion Model</div>
                <div className="settings-group__desc">Fast low-latency model used for editor inline completions</div>
              </div>
              <div className="settings-group__control">
                <Select
                  aria-label="Tab Completion Model"
                  className="settings-select"
                  value={config.tabModel || "__auto__"}
                  onValueChange={(val) => update({ tabModel: val === "__auto__" ? "" : val })}
                >
                  <option value="__auto__">Auto (Fastest Available)</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>{m.label}</option>
                  ))}
                </Select>
              </div>
            </div>
          </>
        )}
      </div>

      <h3 className="settings-group-heading">Codebase Indexing & Ignore Firewall</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Index Repositories for Instant Grep</div>
            <div className="settings-group__desc">
              Use bundled ripgrep indexing for instant file mentions, symbol lookup, and grep across large repos
            </div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.indexForInstantGrep}
              aria-label="Index Repositories for Instant Grep"
              onCheckedChange={(checked) => update({ indexForInstantGrep: checked })}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Ignore Files in .appignore</div>
            <div className="settings-group__desc">
              Files matched by .appignore or .cursorignore are excluded from indexing and AI reads
            </div>
          </div>
          <div className="settings-group__control">
            <Button size="sm" variant="secondary" onClick={() => void openIgnoreEditor()}>
              Edit
            </Button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Included Files Preview</div>
            <div className="settings-group__desc">Inspect which workspace files are visible or blocked by ignore rules</div>
          </div>
          <div className="settings-group__control">
            <Button size="sm" variant="secondary" onClick={() => void openIncludedFiles()}>
              View
            </Button>
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Hierarchical Ignore</div>
            <div className="settings-group__desc">Merge .gitignore, .cursorignore, and .appignore across the workspace</div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.hierarchicalIgnore}
              aria-label="Hierarchical Ignore"
              onCheckedChange={(checked) => update({ hierarchicalIgnore: checked })}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Ignore Symlinks in Search</div>
            <div className="settings-group__desc">Do not traverse symbolic links during workspace search and file indexing</div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.ignoreSymlinks}
              aria-label="Ignore Symlinks in Search"
              onCheckedChange={(checked) => update({ ignoreSymlinks: checked })}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Test Path Against Ignore Rules</div>
            <div className="settings-group__desc">{testResult ?? "Check if a relative path will be included or shielded"}</div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <input
              type="text"
              className="settings-input"
              value={testPathInput}
              onChange={(e) => setTestPathInput(e.target.value)}
              placeholder="e.g. .env or src/index.ts"
            />
            <Button size="sm" variant="secondary" onClick={() => void runIgnoreRuleTest()}>
              Test
            </Button>
          </div>
        </div>
      </div>

      <h3 className="settings-group-heading">Secret & Sensitive File Shield</h3>
      <div className="settings-group">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Auto-Shield Sensitive Credential Files</div>
            <div className="settings-group__desc">Automatically block .env, *.pem, *.key, and SSH keys from indexing</div>
          </div>
          <div className="settings-group__control">
            <Switch
              checked={config.autoShieldSensitiveFiles}
              aria-label="Auto-Shield Sensitive Credential Files"
              onCheckedChange={(checked) => update({ autoShieldSensitiveFiles: checked })}
            />
          </div>
        </div>

        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">Custom Secret Scrubbing Regex Rules</div>
            <div className="settings-group__desc">
              Additional regular expressions masked out of tool outputs before the AI model sees them
            </div>
          </div>
          <div className="settings-group__control settings-group__control--inline">
            <input
              type="text"
              className="settings-input"
              value={newPattern}
              onChange={(e) => setNewPattern(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") addCustomPattern(); }}
              placeholder="e.g. NIN_SECRET_[A-Z0-9]+"
            />
            <Button size="sm" variant="secondary" leadingIcon={<Plus size={11} />} onClick={addCustomPattern}>
              Add
            </Button>
          </div>
        </div>

        {config.customSecretPatterns.length > 0 && (
          <div className="settings-group__row">
            <div className="settings-pill-list settings-pill-list--full">
              {config.customSecretPatterns.map((pat) => (
                <span key={pat} className="settings-pill">
                  <span>{pat}</span>
                  <button
                    type="button"
                    className="settings-pill__remove"
                    aria-label={`Remove pattern ${pat}`}
                    onClick={() => update({ customSecretPatterns: config.customSecretPatterns.filter((p) => p !== pat) })}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <ModalShell
        open={ignoreModalOpen}
        onClose={() => {
          void saveIgnoreFile();
          setIgnoreModalOpen(false);
        }}
        size="md"
        ariaLabel={`Edit ${ignorePath || ".appignore"}`}
      >
        <div className="request-modal__head">
          <div className="request-modal__identity">
            <h2 className="request-modal__title">{`Edit ${ignorePath || ".appignore"}`}</h2>
          </div>
          <button
            type="button"
            className="request-modal__close"
            onClick={() => {
              void saveIgnoreFile();
              setIgnoreModalOpen(false);
            }}
            aria-label="Close"
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="request-modal__body">
          <textarea
            rows={10}
            className="settings-code-block settings-code-block--editable"
            value={ignoreContent}
            onChange={(e) => setIgnoreContent(e.target.value)}
            onBlur={() => void saveIgnoreFile()}
          />
        </div>
        <div className="request-modal__footer">
          <div className="request-modal__actions">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void saveIgnoreFile();
                setIgnoreModalOpen(false);
              }}
            >
              Close
            </Button>
          </div>
        </div>
      </ModalShell>

      <ModalShell
        open={filesModalOpen}
        onClose={() => setFilesModalOpen(false)}
        size="md"
        ariaLabel="Indexed & Excluded Files Preview"
      >
        <div className="request-modal__head">
          <div className="request-modal__identity">
            <h2 className="request-modal__title">Indexed &amp; Excluded Files Preview</h2>
          </div>
          <button
            type="button"
            className="request-modal__close"
            onClick={() => setFilesModalOpen(false)}
            aria-label="Close"
          >
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="request-modal__body">
          <div className="settings-stack">
            <div className="settings-group__title">Included ({indexedFiles?.included.length ?? 0} shown)</div>
            <pre className="settings-code-block">{(indexedFiles?.included ?? []).join("\n") || "(none)"}</pre>
            <div className="settings-group__title">Excluded / Shielded ({indexedFiles?.excluded.length ?? 0} shown)</div>
            <pre className="settings-code-block">{(indexedFiles?.excluded ?? []).join("\n") || "(none)"}</pre>
          </div>
        </div>
      </ModalShell>
    </div>
  );
}
