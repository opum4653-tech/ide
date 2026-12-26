/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { Gauge, RefreshCw, Search, Trash2 } from "lucide-react";
import { Switch } from "@app/primitives";
import {
  providersBenchmark,
  providersToggleModel,
  type ModelEntry,
  type ModelProviderEntry,
  type ProviderBenchmarkResult,
} from "@app/contract/ninsorAgentClient";

interface ModelsCatalogCardProps {
  providers: ModelProviderEntry[];
  models: ModelEntry[];
  onRefresh: () => void | Promise<void>;
  onDeleteCustomModel: (providerId: string, modelId: string) => void;
  onNotify?: (kind: "ok" | "err", text: string) => void;
}

const DEFAULT_VISIBLE_COUNT = 8;

export function ModelsCatalogCard({
  providers,
  models,
  onRefresh,
  onDeleteCustomModel,
  onNotify,
}: ModelsCatalogCardProps) {
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [benchByKey, setBenchByKey] = useState<Record<string, ProviderBenchmarkResult>>({});
  const [benchingKey, setBenchingKey] = useState<string | null>(null);

  useEffect(() => {
    setBenchByKey((prev) => {
      const failedKeys = Object.keys(prev).filter((key) => !prev[key]?.ok);
      if (failedKeys.length === 0) return prev;
      const next = { ...prev };
      for (const key of failedKeys) delete next[key];
      return next;
    });
  }, [providers, models]);

  const providerLabelById = useMemo(() => {
    const map = new Map<string, ModelProviderEntry>();
    for (const p of providers) map.set(p.id, p);
    return map;
  }, [providers]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...models].sort((a, b) => {
      const aEnabled = a.enabled !== false ? 0 : 1;
      const bEnabled = b.enabled !== false ? 0 : 1;
      if (aEnabled !== bEnabled) return aEnabled - bEnabled;
      return (a.name || a.modelId).localeCompare(b.name || b.modelId, undefined, { numeric: true });
    });
    if (!q) return sorted;
    return sorted.filter((m) =>
      `${m.providerId}/${m.modelId} ${m.name ?? ""}`.toLowerCase().includes(q),
    );
  }, [models, search]);

  const displayedModels = showAll || search.trim()
    ? filteredModels
    : filteredModels.slice(0, DEFAULT_VISIBLE_COUNT);
  const hiddenCount = Math.max(0, filteredModels.length - displayedModels.length);

  const handleToggle = async (model: ModelEntry) => {
    const key = `${model.providerId}/${model.modelId}`;
    setTogglingKey(key);
    try {
      await providersToggleModel(model.providerId, model.modelId, model.enabled === false);
      await onRefresh();
    } catch (err) {
      onNotify?.("err", `Failed to toggle model: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setTogglingKey(null);
    }
  };

  const handleBenchmark = async (model: ModelEntry) => {
    const key = `${model.providerId}/${model.modelId}`;
    setBenchingKey(key);
    try {
      const res = await providersBenchmark(model.providerId, model.modelId);
      setBenchByKey((prev) => ({ ...prev, [key]: res }));
      if (!res.ok) {
        onNotify?.("err", `${model.modelId}: ${res.error || `HTTP ${res.httpStatus}`}`);
      }
    } catch (err) {
      onNotify?.("err", `Benchmark error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBenchingKey(null);
    }
  };

  const handleRefreshCatalog = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <>
      <h3 className="settings-group-heading">Model Picker Catalog</h3>
      <div className="settings-group">
        <div className="settings-catalog-toolbar">
          <div className="settings-catalog-search">
            <Search size={13} />
            <input
              type="text"
              className="settings-catalog-search__input"
              placeholder="Search models"
              aria-label="Search models"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="settings-icon-btn"
            aria-label="Refresh model catalog"
            title="Refresh model catalog"
            disabled={refreshing}
            onClick={() => void handleRefreshCatalog()}
          >
            <RefreshCw size={13} className={refreshing ? "spin" : undefined} />
          </button>
        </div>

        {displayedModels.length === 0 ? (
          <div className="settings-group__row">
            <div className="settings-group__info">
              <div className="settings-group__title">
                {search.trim() ? "No models match your search" : "No models configured yet"}
              </div>
              <div className="settings-group__desc">
                {search.trim()
                  ? "Try a different model name or clear the search filter."
                  : "Add an API key below in API Keys to enable models."}
              </div>
            </div>
          </div>
        ) : (
          displayedModels.map((model) => {
            const key = `${model.providerId}/${model.modelId}`;
            const provider = providerLabelById.get(model.providerId);
            const checked = model.enabled !== false && provider?.enabled !== false;
            const bench = benchByKey[key];
            const isEditable = provider?.editable !== false;
            return (
              <div key={key} className="settings-group__row" data-testid={`model-catalog-row-${model.modelId}`}>
                <div className="settings-group__info">
                  <div className="settings-group__title">{model.name || model.modelId}</div>
                  <div className="settings-group__desc">
                    {provider?.label || model.providerId}
                    {model.contextWindow ? ` · ${Math.round(model.contextWindow / 1000)}K ctx` : ""}
                    {model.reasoning ? " · Reasoning" : ""}
                    {bench ? (bench.ok ? ` · ${bench.ttftMs} ms` : ` · ${bench.error || "Failed"}`) : ""}
                  </div>
                </div>
                <div className="settings-group__control settings-group__control--inline">
                  <button
                    type="button"
                    className="settings-icon-btn"
                    title="Benchmark endpoint latency"
                    aria-label={`Benchmark ${model.name || model.modelId}`}
                    disabled={benchingKey === key}
                    onClick={() => void handleBenchmark(model)}
                  >
                    <Gauge size={13} />
                  </button>
                  {isEditable && (
                    <button
                      type="button"
                      className="settings-icon-btn"
                      title="Delete custom model entry"
                      aria-label={`Delete ${model.modelId}`}
                      onClick={() => onDeleteCustomModel(model.providerId, model.modelId)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                  <Switch
                    checked={checked}
                    aria-label={`Toggle ${model.name || model.modelId}`}
                    disabled={togglingKey === key}
                    onCheckedChange={() => void handleToggle(model)}
                  />
                </div>
              </div>
            );
          })
        )}

        {(hiddenCount > 0 || (showAll && filteredModels.length > DEFAULT_VISIBLE_COUNT)) && (
          <div className="settings-group__row">
            <button
              type="button"
              className="settings-accordion-btn"
              onClick={() => setShowAll((prev) => !prev)}
            >
              {showAll ? "Show fewer models" : `Show ${hiddenCount} more`}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
