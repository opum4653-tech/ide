/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@app/nls";
import { Select } from "@app/primitives";
import {
  agentsDefaultsGet,
  agentsDefaultsSave,
  flattenModels,
  providersList,
  type ModelOptionRow,
} from "@app/contract/ninsorAgentClient";
import type { AgentDefaults } from "@app/sharedTypes";
import { setToast } from "@app/state/toastStore";

export function ModelsDefaultsCard() {
  const [models, setModels] = useState<ModelOptionRow[]>([]);
  const [defaults, setDefaults] = useState<AgentDefaults | null>(null);
  const [defaultModel, setDefaultModel] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void Promise.all([
      providersList().then(flattenModels).catch(() => [] as ModelOptionRow[]),
      agentsDefaultsGet().catch(() => null),
    ]).then(([rows, def]) => {
      setModels(rows);
      if (def) {
        setDefaults(def);
        setDefaultModel(def.defaultModel ?? "");
      }
    });
  }, []);

  const handleDefaultChange = async (nextModel: string) => {
    setDefaultModel(nextModel);
    setSaving(true);
    try {
      const next: AgentDefaults = {
        ...(defaults ?? { defaultModel: "", defaultPermission: "" }),
        defaultModel: nextModel,
      };
      await agentsDefaultsSave(next);
      setDefaults(next);
      setToast(localize("settings.models.defaultSaved", "Default session model updated."));
    } catch (e) {
      setToast(String(e).replace(/^Error:\s*/, ""));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-group" data-testid="models-defaults-card">
      <div className="settings-group__row">
        <div className="settings-group__info">
          <div className="settings-group__title">
            {localize("settings.models.defaultSessionModel", "Default Session Model")}
          </div>
          <div className="settings-group__desc">
            {localize("settings.models.defaultSessionModelDesc", "Automatically pre-selected when starting new conversations.")}
          </div>
        </div>
        <div className="settings-group__control">
          <Select
            aria-label="Default Session Model"
            className="settings-select"
            value={defaultModel}
            disabled={saving}
            onValueChange={(val) => void handleDefaultChange(val)}
          >
            <option value="">{localize("settings.assistant.ninsorAgentBuiltinDefault", "Server / Pi Auto Default")}</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} ({m.id})
              </option>
            ))}
          </Select>
        </div>
      </div>
    </div>
  );
}
