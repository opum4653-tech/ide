/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { Switch } from "@app/primitives";
import {
  providersDeleteModel,
  providersSaveModel,
  type ModelEntry,
} from "@app/contract/ninsorAgentClient";
import { useAutoSaveSetting } from "../controller/useAutoSaveSetting";

interface ProviderModelFieldsProps {
  providerId: string;
  existingModel?: ModelEntry;
  providerModels?: ModelEntry[];
  modelPlaceholder: string;
  namePlaceholder: string;
  onRefresh: () => void | Promise<void>;
  onNotify?: (kind: "ok" | "err", text: string) => void;
}

export function ProviderModelFields({
  providerId,
  existingModel,
  providerModels,
  modelPlaceholder,
  namePlaceholder,
  onRefresh,
  onNotify,
}: ProviderModelFieldsProps) {
  const lastSavedIdRef = useRef<string>(existingModel?.modelId ?? "");
  const activeModel =
    (lastSavedIdRef.current && providerModels?.find((m) => m.modelId === lastSavedIdRef.current)) ||
    existingModel ||
    providerModels?.[0];

  const [reasoningEnabled, setReasoningEnabled] = useState<boolean>(() => Boolean(activeModel?.reasoning));
  const latestIdRef = useRef(activeModel?.modelId ?? "");
  const latestNameRef = useRef(activeModel?.name ?? "");
  const latestReasoningRef = useRef<boolean>(Boolean(activeModel?.reasoning));

  useEffect(() => {
    if (activeModel?.reasoning !== undefined) {
      const next = Boolean(activeModel.reasoning);
      latestReasoningRef.current = next;
      setReasoningEnabled(next);
    }
  }, [activeModel?.modelId, activeModel?.reasoning]);

  const persistModel = async (
    nextModelId: string,
    nextDisplayName: string,
    nextReasoning: boolean = latestReasoningRef.current,
  ): Promise<void> => {
    const trimmedId = nextModelId.trim();
    if (!trimmedId) {
      if (activeModel?.modelId) {
        try {
          lastSavedIdRef.current = "";
          await providersDeleteModel(providerId, activeModel.modelId);
          await onRefresh();
        } catch (err) {
          onNotify?.("err", err instanceof Error ? err.message : String(err));
        }
      }
      return;
    }
    try {
      lastSavedIdRef.current = trimmedId;
      await providersSaveModel({
        providerId,
        modelId: trimmedId,
        name: nextDisplayName.trim(),
        reasoning: Boolean(nextReasoning),
      });
      await onRefresh();
    } catch (err) {
      onNotify?.("err", err instanceof Error ? err.message : String(err));
    }
  };

  const modelIdAuto = useAutoSaveSetting({
    value: activeModel?.modelId ?? "",
    onSave: (v: string): Promise<void> => persistModel(v, latestNameRef.current, latestReasoningRef.current),
  });
  latestIdRef.current = modelIdAuto.value;

  const displayNameAuto = useAutoSaveSetting({
    value: activeModel?.name ?? "",
    shouldSave: (): boolean => latestIdRef.current.trim().length > 0,
    onSave: (v: string): Promise<void> => persistModel(latestIdRef.current, v, latestReasoningRef.current),
  });
  latestNameRef.current = displayNameAuto.value;

  const handleToggleReasoning = () => {
    const nextReasoning = !reasoningEnabled;
    latestReasoningRef.current = nextReasoning;
    setReasoningEnabled(nextReasoning);
    if (latestIdRef.current.trim().length > 0) {
      void persistModel(latestIdRef.current, latestNameRef.current, nextReasoning);
    }
  };

  return (
    <>
      <div className="settings-group__row">
        <div className="settings-group__info">
          <div className="settings-group__title">Model ID</div>
        </div>
        <div className="settings-group__control">
          <input
            type="text"
            className="settings-input"
            value={modelIdAuto.value}
            onChange={(e) => {
              latestIdRef.current = e.target.value;
              modelIdAuto.onChange(e.target.value);
            }}
            onBlur={modelIdAuto.onBlur}
            onKeyDown={modelIdAuto.onKeyDown}
            placeholder={modelPlaceholder}
          />
        </div>
      </div>
      <div className="settings-group__row">
        <div className="settings-group__info">
          <div className="settings-group__title">Display Name</div>
        </div>
        <div className="settings-group__control">
          <input
            type="text"
            className="settings-input"
            value={displayNameAuto.value}
            onChange={(e) => {
              latestNameRef.current = e.target.value;
              displayNameAuto.onChange(e.target.value);
            }}
            onBlur={displayNameAuto.onBlur}
            onKeyDown={displayNameAuto.onKeyDown}
            placeholder={namePlaceholder}
          />
        </div>
      </div>
      <div className="settings-group__row">
        <div className="settings-group__info">
          <div className="settings-group__title">Supports Reasoning</div>
          <div className="settings-group__desc">
            Enable thinking effort tiers and reasoning_content streaming for this model.
          </div>
        </div>
        <div className="settings-group__control">
          <Switch
            checked={reasoningEnabled}
            aria-label="Supports Reasoning"
            onCheckedChange={() => handleToggleReasoning()}
          />
        </div>
      </div>
    </>
  );
}
