/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { localize } from "@app/nls";
import { Button, Skeleton } from "@app/ui-primitives";
import { product } from "@app/product";
import { confirm } from "@app/platform/electron-api";
import {
  flattenModels,
  internalReload,
  providersDeleteModel,
  providersList,
  providersPolicy,
  providersSyncServer,
  type ModelEntry,
  type ModelGovernancePolicy,
  type ModelProviderEntry,
} from "@app/ui-contract/pi-client";
import { ModelsApiKeysCard } from "./ModelsApiKeysCard";
import { ModelsCatalogCard } from "./ModelsCatalogCard";
import { ModelsRoutingCard } from "./ModelsRoutingCard";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";

export function ModelsSettingsPanel({ onModelsChanged }: { onModelsChanged?: () => void }) {
  const [providers, setProviders] = useState<ModelProviderEntry[]>([]);
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [policy, setPolicy] = useState<ModelGovernancePolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingServer, setSyncingServer] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const providersVersion = useLiveStatusStore((s) => s.providersVersion);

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
  }, [providersVersion]);

  const enabledModels = useMemo(() => flattenModels({ providers, models }), [providers, models]);
  const refreshCatalog = () => internalReload("models").catch(() => undefined);

  const handleFullRefresh = async () => {
    await refreshCatalog();
    await reload();
    await onModelsChanged?.();
  };

  const handleSyncServer = async () => {
    setSyncingServer(true);
    setMsg(null);
    try {
      const res = await providersSyncServer();
      await onModelsChanged?.();
      await reload();
      if (res.status === "synced") setMsg({ kind: "ok", text: `Synced ${res.modelsCount} server model(s).` });
      else if (res.status === "cached") setMsg({ kind: "ok", text: `Loaded ${res.modelsCount} cached server model(s).` });
      else if (res.status === "unconfigured") setMsg({ kind: "ok", text: "Server catalog endpoint is not configured yet." });
      else setMsg({ kind: "err", text: `Sync failed: ${res.error ?? "Unknown error"}` });
    } catch (e) {
      setMsg({ kind: "err", text: `Sync failed: ${String(e)}` });
    } finally {
      setSyncingServer(false);
    }
  };

  const handleDeleteModel = async (providerId: string, modelId: string) => {
    if (!(await confirm(`Delete model "${modelId}"?`, { tone: "danger" }))) return;
    setMsg(null);
    try {
      await providersDeleteModel(providerId, modelId);
      await handleFullRefresh();
      setMsg({ kind: "ok", text: "Model deleted." });
    } catch (e) {
      setMsg({ kind: "err", text: `Delete failed: ${String(e)}` });
    }
  };

  if (loading) {
    return (
      <div className="settings-section" data-testid="settings-page-models">
        <h2 className="settings-section__title">{localize("settings.models.heading", "Models")}</h2>
        <Skeleton width="60%" height={16} />
        <Skeleton width="100%" height={120} />
      </div>
    );
  }

  return (
    <div className="settings-section" data-testid="settings-page-models">
      <h2 className="settings-section__title">{localize("settings.models.heading", "Models")}</h2>
      <p className="settings-section__desc">
        Choose which models appear in the model picker, route task subagents, and configure personal, cloud, or local providers.
      </p>

      {msg && (
        <div
          className={
            "models-settings-panel__notice models-settings-panel__notice--" +
            (msg.kind === "ok" ? "ok" : "error")
          }
          role="status"
        >
          {msg.text}
        </div>
      )}

      <ModelsRoutingCard
        enabledModels={enabledModels}
        onDefaultsUpdated={() => void onModelsChanged?.()}
      />

      <ModelsCatalogCard
        providers={providers}
        models={models}
        onRefresh={handleFullRefresh}
        onDeleteCustomModel={(providerId, modelId) => void handleDeleteModel(providerId, modelId)}
        onNotify={(kind, text) => setMsg({ kind, text })}
      />

      {policy?.serverConfigured && (
        <>
          <h3 className="settings-group-heading">{`${product.nameShort} Managed Cloud`}</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Server Model Catalog</div>
                <div className="settings-group__desc">
                  Status: {policy.serverStatus}
                  {policy.serverSyncedAt ? ` · Last synced ${new Date(policy.serverSyncedAt).toLocaleString()}` : ""}
                </div>
              </div>
              <div className="settings-group__control">
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<RefreshCw size={11} className={syncingServer ? "spin" : undefined} />}
                  disabled={syncingServer}
                  onClick={() => void handleSyncServer()}
                >
                  {syncingServer ? "Syncing…" : "Sync Cloud"}
                </Button>
              </div>
            </div>
          </div>
        </>
      )}

      <ModelsApiKeysCard
        providers={providers}
        models={models}
        onRefresh={handleFullRefresh}
        onNotify={(kind, text) => setMsg({ kind, text })}
      />
    </div>
  );
}
