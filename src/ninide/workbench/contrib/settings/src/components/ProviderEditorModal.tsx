/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useId, useState } from "react";
import { ChevronDown, Eye, EyeOff, X } from "lucide-react";
import type {
  ApiBackend,
  AuthScheme,
  ModelGovernancePolicy,
  ModelProviderEntry,
  ProviderKind,
} from "@ninide/ui-contract/pi-client";
import {
  PROVIDER_PRESETS as PRESETS,
  USER_BYOK_PRESET_KINDS,
} from "../controller/settingsModelPresets";

export interface ProviderDraft {
  providerKind: ProviderKind;
  apiKey: string;
  baseUrl: string;
  apiBackend: ApiBackend;
  authScheme: AuthScheme;
  contextWindow: string;
}

export function ProviderEditorModal({
  draft,
  original,
  policy,
  onCancel,
  onSave,
}: {
  draft: ProviderDraft;
  original?: ModelProviderEntry;
  policy?: ModelGovernancePolicy | null;
  onCancel: () => void;
  onSave: (draft: ProviderDraft, original?: ModelProviderEntry) => void;
}) {
  const [form, setForm] = useState<ProviderDraft>({ ...draft });
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();

  type TestStatus = "idle" | "testing" | "ok" | "degraded" | "unreachable" | "error";
  const [testStatus, setTestStatus] = useState<TestStatus>("idle");
  const [testMessage, setTestMessage] = useState<string>("");

  const userByokKinds = USER_BYOK_PRESET_KINDS;
  const byokSlotsRemaining = policy ? Math.max(0, policy.maxUserByokProviders - policy.userByokCount) : null;

  const handleTestConnection = async () => {
    setTestStatus("testing");
    setTestMessage("Testing…");
    try {
      const w = window as unknown as { api: { invoke: (ch: string, args: unknown) => Promise<unknown> } };
      const snap = (await w.api.invoke("agent:providers-test", {
        baseUrl: form.baseUrl,
        apiKey: form.apiKey,
        providerKind: form.providerKind,
        ...(original?.id ? { providerId: original.id } : {}),
      })) as { status?: string; modelsCount?: number; latencyMs?: number; errorCode?: string; errorMessage?: string; probe?: string };
      if (snap.status === "healthy") {
        setTestStatus("ok");
        const summary = snap.probe === "messages"
          ? `Chat endpoint reachable (${snap.latencyMs ?? "?"} ms)`
          : `${snap.modelsCount ?? 0} model(s) reachable (${snap.latencyMs ?? "?"} ms)`;
        setTestMessage(summary);
      } else if (snap.status === "degraded") {
        setTestStatus("degraded");
        setTestMessage(`Degraded: ${snap.errorCode ?? "?"} — ${snap.errorMessage ?? "Service returned non-2xx status"}`);
      } else if (snap.status === "unreachable") {
        setTestStatus("unreachable");
        setTestMessage(`Unavailable: ${snap.errorCode ?? "?"} — ${snap.errorMessage ?? "Unable to connect to service"}`);
      } else {
        setTestStatus("error");
        setTestMessage(`? Unknown status: ${snap.status}`);
      }
    } catch (err) {
      setTestStatus("error");
      setTestMessage(`IPC bridge error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const preset = PRESETS[form.providerKind] ?? PRESETS.openai!;
  const needsBaseUrl = !preset.baseUrl;

  const handleProviderChange = (kind: ProviderKind) => {
    const p = PRESETS[kind] ?? PRESETS.openai!;
    setForm((f) => ({
      ...f,
      providerKind: kind,
      baseUrl: p.baseUrl ?? "",
      apiBackend: p.apiBackend ?? f.apiBackend,
      authScheme: p.authScheme ?? f.authScheme,
    }));
    setShowAdvanced(!p.baseUrl);
  };

  const canSave = (() => {
    if (needsBaseUrl && !form.baseUrl.trim()) return false;
    if (!original && !form.apiKey.trim()) return false;
    if (form.apiKey.startsWith("•")) return false;
    return true;
  })();

  const handleSaveClick = () => {
    setError(null);
    if (!canSave) {
      setError(needsBaseUrl && !form.baseUrl.trim() ? "Please enter a Base URL." : "Please enter an API Key.");
      return;
    }
    onSave(form, original);
  };

  return (
    <div className="models-settings-panel__editor-overlay" role="dialog" aria-modal="true">
      <div className="models-settings-panel__editor">
        <header className="models-settings-panel__editor-header">
          <div className="models-settings-panel__editor-title-group">
            <div className="models-settings-panel__editor-title">
              {original ? "Edit Provider" : "Add Provider"}
            </div>
            <div className="models-settings-panel__editor-note">
              {byokSlotsRemaining !== null && !original
                ? `Personal API slots remaining: ${byokSlotsRemaining}/${policy?.maxUserByokProviders ?? 2}`
                : "Supports OpenAI, Anthropic, and DeepSeek personal API keys"}
            </div>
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
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-kind`}>Provider</label>
            <div className="models-settings-panel__select-shell">
              <select
                id={`${fieldId}-kind`}
                className="models-settings-panel__select"
                value={form.providerKind}
                onChange={(e) => handleProviderChange(e.target.value as ProviderKind)}
                disabled={!!original}
              >
                {userByokKinds.map((k) => (
                  <option key={k} value={k}>
                    {PRESETS[k]?.label ?? k}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} strokeWidth={1.75} className="models-settings-panel__select-arrow" />
            </div>
          </div>

          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-key`}>
              {original?.apiKey ? "API Key (Saved)" : "API Key"}
            </label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-key`}
                className="models-settings-panel__input models-settings-panel__input--with-trailing-icon"
                type={showKey ? "text" : "password"}
                value={form.apiKey}
                onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
                placeholder={original ? "Saved (re-enter to replace, leave blank to keep)" : preset.placeholderKey}
              />
              <button
                className="cb-button cb-button--ghost cb-button--small cb-button--icon-only models-settings-panel__input-toggle"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? "Hide" : "Show"}
                type="button"
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-ctx`}>Context Window (tokens, optional)</label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-ctx`}
                className="models-settings-panel__input"
                type="number"
                min={1}
                value={form.contextWindow}
                onChange={(e) => setForm((f) => ({ ...f, contextWindow: e.target.value }))}
                placeholder="e.g. 128000 (leave blank for default)"
              />
            </div>
          </div>

          <button
            className="models-settings-panel__advanced-toggle"
            onClick={() => setShowAdvanced((s) => !s)}
            type="button"
          >
            <ChevronDown
              size={14}
              strokeWidth={1.75}
              style={{
                transition: "transform 0.15s",
                transform: showAdvanced ? "rotate(180deg)" : "none",
              }}
            />
            Advanced
          </button>

          {showAdvanced && (
            <div className="models-settings-panel__advanced">
              <div className="models-settings-panel__field">
                <label className="models-settings-panel__label" htmlFor={`${fieldId}-baseurl`}>Base URL</label>
                <div className="models-settings-panel__input-shell">
                  <input
                    id={`${fieldId}-baseurl`}
                    className="models-settings-panel__input"
                    value={form.baseUrl}
                    onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                    placeholder="https://api.example.com/v1"
                    disabled={!!preset.baseUrl}
                  />
                </div>
              </div>
              <div className="models-settings-panel__field-row">
                <div className="models-settings-panel__field">
                  <label className="models-settings-panel__label" htmlFor={`${fieldId}-backend`}>
                    Protocol
                    {preset.apiBackend && form.apiBackend !== preset.apiBackend && (
                      <span
                        className="models-settings-panel__hint"
                        title="Overrode preset protocol; will connect using selected protocol."
                      >
                        {" "}Overridden
                      </span>
                    )}
                  </label>
                  <div className="models-settings-panel__select-shell">
                    <select
                      id={`${fieldId}-backend`}
                      className="models-settings-panel__select"
                      value={form.apiBackend}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, apiBackend: e.target.value as ApiBackend }))
                      }
                    >
                      <option value="chat_completions">chat_completions</option>
                      <option value="responses">responses</option>
                      <option value="messages">messages</option>
                    </select>
                    <ChevronDown size={14} strokeWidth={1.75} className="models-settings-panel__select-arrow" />
                  </div>
                </div>
                <div className="models-settings-panel__field">
                  <label className="models-settings-panel__label" htmlFor={`${fieldId}-auth`}>
                    Auth Scheme
                    {preset.authScheme && form.authScheme !== preset.authScheme && (
                      <span
                        className="models-settings-panel__hint"
                        title="Overrode preset auth; will connect using selected auth."
                      >
                        {" "}Overridden
                      </span>
                    )}
                  </label>
                  <div className="models-settings-panel__select-shell">
                    <select
                      id={`${fieldId}-auth`}
                      className="models-settings-panel__select"
                      value={form.authScheme}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, authScheme: e.target.value as AuthScheme }))
                      }
                    >
                      <option value="bearer">bearer</option>
                      <option value="x_api_key">x_api_key</option>
                    </select>
                    <ChevronDown size={14} strokeWidth={1.75} className="models-settings-panel__select-arrow" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && <div className="models-settings-panel__editor-error">{error}</div>}
          {testStatus !== "idle" && (
            <div
              className="models-settings-panel__editor-error"
              data-testid="provider-test-result"
              data-status={testStatus}
            >
              {testMessage}
            </div>
          )}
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
            type="button"
            className="cb-button cb-button--secondary cb-button--medium models-settings-panel__editor-test"
            onClick={handleTestConnection}
            disabled={testStatus === "testing" || !form.baseUrl}
            data-testid="provider-test-button"
          >
            <span className="cb-button__content">
              {testStatus === "testing" ? "Testing…" : "Test Connection"}
            </span>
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
