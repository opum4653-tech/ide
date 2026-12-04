/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { localize } from "@ninide/nls";
import { Button, Skeleton } from "@ninide/ui-primitives";
import {
  internalReload,
  providersDeleteModel,
  providersDeleteProvider,
  providersList,
  providersPolicy,
  providersSaveModel,
  providersSaveProvider,
  providersSyncServer,
  type ModelEntry,
  type ModelGovernancePolicy,
  type ModelProviderEntry,
} from "@ninide/ui-contract/pi-client";
import { confirm } from "@ninide/platform/electron-api";
import { PROVIDER_PRESETS as PRESETS } from "../controller/settingsModelPresets";
import { ModelEditorModal } from "./ModelEditorModal";
import { ModelsDefaultsCard } from "./ModelsDefaultsCard";
import { ProviderEditorModal, type ProviderDraft } from "./ProviderEditorModal";

function providerDisplayTitle(provider: ModelProviderEntry): string {
  if (provider.id === "ninide-server") return provider.label || "NinIDE Server Models";
  return PRESETS[provider.providerKind]?.label || provider.label || provider.providerKind;
}

export function ModelsSettingsPanel({ onModelsChanged }: { onModelsChanged?: () => void }) {
  const [providers, setProviders] = useState<ModelProviderEntry[]>([]);
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [policy, setPolicy] = useState<ModelGovernancePolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingServer, setSyncingServer] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [editingProvider, setEditingProvider] = useState<{
    original?: ModelProviderEntry;
    draft: ProviderDraft;
  } | null>(null);
  const [editingModel, setEditingModel] = useState<{
    providerId: string;
    original?: ModelEntry;
    modelId?: string;
    name: string;
    contextWindow: string;
    reasoning: boolean;
  } | null>(null);

  const reload = async () => {
    try {
      const [list, nextPolicy] = await Promise.all([
        providersList(),
        providersPolicy().catch(() => null),
      ]);
      setProviders(list.providers);
      setModels(list.models);
      setPolicy(list.policy ?? nextPolicy ?? null);
    } catch (e) {
      setMsg({ kind: "err", text: `Failed to load models: ${String(e)}` });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, []);

  const refreshCatalog = () => internalReload("models").catch(() => {});

  const handleSyncServer = async () => {
    setSyncingServer(true);
    setMsg(null);
    try {
      const res = await providersSyncServer();
      await onModelsChanged?.();
      await reload();
      if (res.status === "synced") {
        setMsg({ kind: "ok", text: `Synced ${res.modelsCount} server model(s).` });
      } else if (res.status === "cached") {
        setMsg({ kind: "ok", text: `Loaded ${res.modelsCount} cached server model(s).` });
      } else if (res.status === "unconfigured") {
        setMsg({ kind: "ok", text: "Server catalog endpoint is not configured yet." });
      } else {
        setMsg({ kind: "err", text: `Sync failed: ${res.error ?? "Unknown error"}` });
      }
    } catch (e) {
      setMsg({ kind: "err", text: `Sync failed: ${String(e)}` });
    } finally {
      setSyncingServer(false);
    }
  };

  const handleSaveProvider = async (draft: ProviderDraft, original?: ModelProviderEntry) => {
    setMsg(null);
    try {
      const id = original?.id ?? draft.providerKind;
      await providersSaveProvider({
        id,
        providerKind: draft.providerKind,
        label: original?.label ?? PRESETS[draft.providerKind]?.label,
        apiKey: draft.apiKey.trim() || undefined,
        baseUrl: draft.baseUrl.trim() || undefined,
        apiBackend: draft.apiBackend,
        authScheme: draft.authScheme,
        contextWindow: draft.contextWindow ? Number(draft.contextWindow) : undefined,
      });
      await refreshCatalog();
      await onModelsChanged?.();
      setEditingProvider(null);
      await reload();
      setMsg({ kind: "ok", text: "Personal API provider saved." });
    } catch (e) {
      setMsg({ kind: "err", text: `Save failed: ${String(e)}` });
    }
  };

  const handleDeleteProvider = async (p: ModelProviderEntry) => {
    const count = models.filter((m) => m.providerId === p.id).length;
    const text = count > 0
      ? `Delete "${providerDisplayTitle(p)}" and its ${count} model(s)?`
      : `Delete "${providerDisplayTitle(p)}"?`;
    if (!(await confirm(text, { tone: "danger" }))) return;
    setMsg(null);
    try {
      await providersDeleteProvider(p.id);
      await refreshCatalog();
      await onModelsChanged?.();
      await reload();
      setMsg({ kind: "ok", text: "Provider removed." });
    } catch (e) {
      setMsg({ kind: "err", text: `Delete failed: ${String(e)}` });
    }
  };

  const handleSaveModel = async (
    providerId: string,
    modelId: string,
    name: string,
    contextWindow: string,
    reasoning: boolean,
  ) => {
    setMsg(null);
    try {
      await providersSaveModel({
        modelId: modelId.trim(),
        providerId,
        name: name.trim() || undefined,
        contextWindow: contextWindow ? Number(contextWindow) : undefined,
        reasoning,
      });
      await refreshCatalog();
      await onModelsChanged?.();
      setEditingModel(null);
      await reload();
      setMsg({ kind: "ok", text: "Model saved." });
    } catch (e) {
      setMsg({ kind: "err", text: `Save failed: ${String(e)}` });
    }
  };

  const handleDeleteModel = async (m: ModelEntry) => {
    if (!(await confirm(`Delete model "${m.name || m.modelId}"?`, { tone: "danger" }))) return;
    setMsg(null);
    try {
      await providersDeleteModel(m.providerId, m.modelId);
      await refreshCatalog();
      await onModelsChanged?.();
      await reload();
      setMsg({ kind: "ok", text: "Model deleted." });
    } catch (e) {
      setMsg({ kind: "err", text: `Delete failed: ${String(e)}` });
    }
  };

  const newProviderDraft: ProviderDraft = useMemo(
    () => ({
      providerKind: "openai",
      apiKey: "",
      baseUrl: PRESETS.openai?.baseUrl ?? "",
      apiBackend: PRESETS.openai?.apiBackend ?? "chat_completions",
      authScheme: PRESETS.openai?.authScheme ?? "bearer",
      contextWindow: "",
    }),
    [],
  );

  const serverModels = models.filter((m) => m.providerId === "ninide-server");
  const personalProviders = providers.filter((p) => p.id !== "ninide-server");
  const maxByok = policy?.maxUserByokProviders ?? 2;
  const usedByok = policy?.userByokCount ?? personalProviders.length;

  const serverStatusText = !policy
    ? "Checking server catalog…"
    : policy.serverStatus === "synced"
      ? `Synced${policy.serverSyncedAt ? ` (${new Date(policy.serverSyncedAt).toLocaleString()})` : ""} · ${serverModels.length} model(s)`
      : policy.serverStatus === "cached"
        ? `Offline cache active · ${serverModels.length} model(s)`
        : policy.serverStatus === "error"
          ? `Sync error: ${policy.serverError ?? "Unable to reach server"}`
          : policy.serverConfigured
            ? "Configured — click Sync to refresh server models"
            : "Models are managed centrally from your workspace server catalog";

  return (
    <div className="settings-section" data-testid="settings-page-models">
      <h2 className="settings-section__title">{localize("settings.nav.models", "Models")}</h2>

      <h3 className="settings-group-heading">Server Models</h3>
      <div className="settings-group" data-testid="server-models-section">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">NinIDE Server Catalog</div>
            <div className="settings-group__desc">{serverStatusText}</div>
          </div>
          <div className="settings-group__control">
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<RefreshCw size={12} className={syncingServer ? "models-settings-panel__spin" : undefined} />}
              onClick={() => void handleSyncServer()}
              disabled={syncingServer}
              data-testid="sync-server-models-button"
            >
              {syncingServer ? "Syncing…" : "Sync"}
            </Button>
          </div>
        </div>
        {serverModels.map((m) => (
          <div key={m.modelId} className="settings-group__row settings-model-subrow">
            <div className="settings-group__info">
              <div className="settings-group__title">{m.name || m.modelId}</div>
              <div className="settings-group__desc">
                <code>{m.modelId}</code>
                {m.contextWindow ? ` · ${m.contextWindow.toLocaleString()} ctx` : ""}
              </div>
            </div>
          </div>
        ))}
      </div>

      <h3 className="settings-group-heading">Session Defaults</h3>
      <ModelsDefaultsCard />

      <h3 className="settings-group-heading">Personal API Keys</h3>
      <div className="settings-group" data-testid="personal-api-section">
        <div className="settings-group__row">
          <div className="settings-group__info">
            <div className="settings-group__title">
              Limited Personal API Providers ({usedByok}/{maxByok})
            </div>
            <div className="settings-group__desc">
              Optional personal keys for {policy?.allowedUserByokKinds.join(", ") ?? "openai, anthropic, deepseek"}.
            </div>
          </div>
          <div className="settings-group__control">
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Plus size={12} />}
              onClick={() => setEditingProvider({ draft: { ...newProviderDraft } })}
              disabled={usedByok >= maxByok}
            >
              Add API Key
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="settings-inline-drawer">
            <Skeleton count={2} height={22} />
          </div>
        ) : personalProviders.length === 0 ? (
          <div className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__desc">
                No personal API keys configured. Sync Server Models above or add up to {maxByok} personal API keys.
              </div>
            </div>
          </div>
        ) : (
          personalProviders.map((provider) => {
            const pModels = models.filter((m) => m.providerId === provider.id);
            return (
              <div key={provider.id} className="settings-model-provider-block">
                <div className="settings-group__row">
                  <div className="settings-group__info">
                    <div className="settings-group__title">{providerDisplayTitle(provider)}</div>
                    <div className="settings-group__desc">
                      {provider.apiKey ? "API key saved" : "Key not set"}
                      {provider.baseUrl ? ` · ${provider.baseUrl}` : ""}
                      {` · ${pModels.length} model(s)`}
                    </div>
                  </div>
                  <div className="settings-group__control settings-group__control--inline">
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Plus size={12} />}
                      onClick={() =>
                        setEditingModel({
                          providerId: provider.id,
                          modelId: "",
                          name: "",
                          contextWindow: "",
                          reasoning: false,
                        })
                      }
                    >
                      Add Model
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setEditingProvider({
                          original: provider,
                          draft: {
                            providerKind: provider.providerKind,
                            apiKey: "",
                            baseUrl: provider.baseUrl ?? "",
                            apiBackend: provider.apiBackend ?? "chat_completions",
                            authScheme: provider.authScheme ?? "bearer",
                            contextWindow: provider.contextWindow ? String(provider.contextWindow) : "",
                          },
                        })
                      }
                      aria-label={`Edit ${providerDisplayTitle(provider)}`}
                    >
                      <Pencil size={12} />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleDeleteProvider(provider)}
                      aria-label={`Delete ${providerDisplayTitle(provider)}`}
                    >
                      <Trash2 size={12} />
                    </Button>
                  </div>
                </div>

                {pModels.map((m) => (
                  <div key={m.modelId} className="settings-group__row settings-model-subrow">
                    <div className="settings-group__info">
                      <div className="settings-group__title">{m.name || m.modelId}</div>
                      <div className="settings-group__desc">
                        <code>{m.modelId}</code>
                        {m.contextWindow ? ` · ${m.contextWindow.toLocaleString()} ctx` : ""}
                      </div>
                    </div>
                    <div className="settings-group__control settings-group__control--inline">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setEditingModel({
                            providerId: provider.id,
                            original: m,
                            modelId: m.modelId,
                            name: m.name ?? "",
                            contextWindow: m.contextWindow ? String(m.contextWindow) : "",
                            reasoning: m.reasoning ?? false,
                          })
                        }
                        aria-label={`Edit model ${m.modelId}`}
                      >
                        <Pencil size={12} />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleDeleteModel(m)}
                        aria-label={`Delete model ${m.modelId}`}
                      >
                        <Trash2 size={12} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            );
          })
        )}
      </div>

      {msg && <div className={`settings__msg settings__msg--${msg.kind}`}>{msg.text}</div>}

      {editingProvider && (
        <ProviderEditorModal
          draft={editingProvider.draft}
          original={editingProvider.original}
          policy={policy}
          onCancel={() => setEditingProvider(null)}
          onSave={handleSaveProvider}
        />
      )}

      {editingModel && (
        <ModelEditorModal
          providerId={editingModel.providerId}
          original={editingModel.original}
          initialName={editingModel.name}
          initialContextWindow={editingModel.contextWindow}
          initialReasoning={editingModel.reasoning}
          onCancel={() => setEditingModel(null)}
          onSave={(modelId, name, cw, reasoning) =>
            handleSaveModel(editingModel.providerId, modelId, name, cw, reasoning)
          }
        />
      )}
    </div>
  );
}
