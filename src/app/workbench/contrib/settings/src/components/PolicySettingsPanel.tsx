/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { localize } from "@app/nls";
import { useSlotComponents } from "@app/ui-runtime/client";
import {
  readPolicySectionMeta,
  type PolicySectionComponent,
} from "../policy/controller/sectionContract";
import { useT } from "@/lib/platform/localization";
import {
  mergeRules,
  getPolicyValue,
  isModelAllowed,
  canUploadSkill,
  getLockedPermissionMode,
  serializePolicySet,
  deserializePolicySet,
  type PolicyRule,
  type PolicySet,
} from "@app/platform/security/policy-engine";
import { Select } from "@app/ui-primitives";
import { CheckIcon, XCloseIcon } from "@app/ui-primitives/icons";
import { invoke } from "@app/platform/electron-api";
import { useLiveStatusStore } from "@app/ui-state/live-status-store";

const POLICY_KEY = "app.policy";

function loadPolicy(): PolicySet {
  if (typeof window === "undefined") return { rules: [] };
  try {
    const raw = window.localStorage.getItem(POLICY_KEY);
    if (!raw) return { rules: [] };
    return deserializePolicySet(raw);
  } catch {
    return { rules: [] };
  }
}

function savePolicy(set: PolicySet): void {
  try {
    window.localStorage.setItem(POLICY_KEY, serializePolicySet(set));
  } catch {
     
  }
}

export function PolicySettingsPanel({ onToast: _onToast }: { onToast?: (msg: string) => void }) {
  const [policy, setPolicy] = useState<PolicySet>({ rules: [] });
  const [modelInput, setModelInput] = useState("");
  const [featureInput, setFeatureInput] = useState("");
  const policyVersion = useLiveStatusStore((s) => s.policyVersion);

  useEffect(() => {
    setPolicy(loadPolicy());
    void invoke<{ rules: PolicyRule[] }>("policy:get")
      .then((remote) => {
        const next = mergeRules(remote.rules ?? []);
        setPolicy(next);
        savePolicy(next);
      })
      .catch(() => undefined);
  }, [policyVersion]);

  const update = (rules: PolicyRule[]) => {
    const merged = mergeRules(rules);
    savePolicy(merged);
    setPolicy(merged);
    void invoke("policy:save", { policy: merged }).catch(() => _onToast?.(localize("policy.persistFailed", "Policy updated locally, but Electron persistence failed")));
  };

  const whitelist = getPolicyValue<string[]>(policy, "model-whitelist") ?? [];
  const disabledFeatures = getPolicyValue<string[]>(policy, "disabled-features") ?? [];
  const lockedMode = getLockedPermissionMode(policy);

  const slotSections = useSlotComponents("settings.policy.section");
  const policySections = useMemo(() => {
    const out: PolicySectionComponent[] = [];
    for (const entry of slotSections) {
      if (typeof entry !== "function") continue;
      if (!readPolicySectionMeta(entry)) continue;
      out.push(entry as unknown as PolicySectionComponent);
    }
    return out.sort(
      (a, b) => (a.policySection.order ?? 0) - (b.policySection.order ?? 0),
    );
  }, [slotSections]);

  const addModel = () => {
    const m = modelInput.trim();
    if (!m || whitelist.includes(m)) return;
    update([...policy.rules, { type: "model-whitelist", value: [...whitelist, m], priority: 1 }]);
    setModelInput("");
  };
  const removeModel = (m: string) => {
    update([...policy.rules, { type: "model-whitelist", value: whitelist.filter((x) => x !== m), priority: 1 }]);
  };
  const addFeature = () => {
    const f = featureInput.trim();
    if (!f || disabledFeatures.includes(f)) return;
    update([...policy.rules, { type: "disabled-features", value: [...disabledFeatures, f], priority: 1 }]);
    setFeatureInput("");
  };
  const removeFeature = (f: string) => {
    update([...policy.rules, { type: "disabled-features", value: disabledFeatures.filter((x) => x !== f), priority: 1 }]);
  };
  const toggleSkillUpload = () => {
    const current = canUploadSkill(policy);
    update([...policy.rules, { type: "skill-upload", value: current, priority: 0 }, { type: "skill-upload", value: !current, priority: 1 }]);
  };
  const setPermissionMode = (mode: "agent" | "plan" | "debug" | "ask" | "") => {
    const rules = policy.rules.filter((r) => r.type !== "permission-mode");
    if (mode) rules.push({ type: "permission-mode", value: mode, priority: 1 });
    update(rules);
  };
   
  const tLockedNone = useT("permission.lockedModeNone");
  const tAgent = useT("permission.modes.agent");
  const tPlan = useT("permission.modes.plan");
  const tDebug = useT("permission.modes.debug");
  const tAsk = useT("permission.modes.ask");

  return (
    <div
      className="policy-panel"
      role="region"
      aria-label={localize("policy.title", "Policy Settings")}
      data-testid="policy-panel"
    >
      <div className="policy-panel__head">
        <span className="policy-panel__title">{localize("policy.title", "Policy Settings")}</span>
        <span className="policy-panel__hint">{localize("policy.hint", "Local policy control (portable alternative to enterprise policy)")}</span>
      </div>

      {null}
      <div className="policy-panel__section">
        <div className="policy-panel__section-title">{localize("policy.modelWhitelist", "Model Allowlist")} {whitelist.length > 0 && `(${whitelist.length})`}</div>
        {whitelist.length > 0 ? (
          <div className="policy-panel__chips">
            {whitelist.map((m) => (
              <span key={m} className="policy-panel__chip">
                {m}
                <button type="button" onClick={() => removeModel(m)} aria-label={localize("policy.removeModelAria", "Remove {0}", m)}>×</button>
              </span>
            ))}
          </div>
        ) : (
          <p className="policy-panel__muted">{localize("policy.unlimitedModels", "Unrestricted (all models available)")}</p>
        )}
        <div className="policy-panel__input-row">
          <input type="text" placeholder={localize("policy.modelIdPlaceholder", "Model ID (e.g. gpt-4)")} value={modelInput} onChange={(e) => setModelInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addModel()} />
          <button type="button" onClick={addModel}>{localize("common.add", "Add")}</button>
        </div>
      </div>

      {null}
      <div className="policy-panel__section">
        <div className="policy-panel__section-title">{localize("policy.skillUpload", "Skill Upload")}</div>
        <label className="policy-panel__toggle">
          <input type="checkbox" checked={canUploadSkill(policy)} onChange={toggleSkillUpload} />
          <span>{localize("policy.allowSkillUpload", "Allow uploading / installing skills")}</span>
        </label>
      </div>

      {null}
      <div className="policy-panel__section">
        <div className="policy-panel__section-title">{localize("policy.lockPermissionMode", "Locked Permission Mode")}</div>
        <Select
          aria-label={localize("policy.lockPermissionMode", "Locked Permission Mode")}
          value={lockedMode ?? ""}
          onValueChange={(val) => setPermissionMode(val as "agent" | "plan" | "debug" | "ask" | "")}
        >
          <option value="">{tLockedNone}</option>
          <option value="agent">{tAgent}</option>
          <option value="plan">{tPlan}</option>
          <option value="debug">{tDebug}</option>
          <option value="ask">{tAsk}</option>
        </Select>
      </div>

      {null}
      <div className="policy-panel__section">
        <div className="policy-panel__section-title">{localize("policy.disabledFeatures", "Disabled Features")} {disabledFeatures.length > 0 && `(${disabledFeatures.length})`}</div>
        {disabledFeatures.length > 0 ? (
          <div className="policy-panel__chips">
            {disabledFeatures.map((f) => (
              <span key={f} className="policy-panel__chip policy-panel__chip--danger">
                {f}
                <button type="button" onClick={() => removeFeature(f)} aria-label={localize("policy.enableFeatureAria", "Enable {0}", f)}>×</button>
              </span>
            ))}
          </div>
        ) : (
          <p className="policy-panel__muted">{localize("policy.noDisabledFeatures", "No disabled features")}</p>
        )}
        <div className="policy-panel__input-row">
          <input type="text" placeholder={localize("policy.featureNamePlaceholder", "Feature name (e.g. browser-preview)")} value={featureInput} onChange={(e) => setFeatureInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addFeature()} />
          <button type="button" onClick={addFeature}>{localize("common.disable", "Disable")}</button>
        </div>
      </div>

      {null}
      <div className="policy-panel__section">
        <div className="policy-panel__section-title">{localize("policy.previewCheck", "Policy Check (Preview)")}</div>
        <div className="policy-panel__checks">
          <span className={isModelAllowed(policy, "gpt-4") ? "ok" : "deny"}>
            gpt-4:{" "}
            {isModelAllowed(policy, "gpt-4") ? (
              <>
                <CheckIcon size="sm" /> {localize("policy.allowed", "Allowed")}
              </>
            ) : (
              <>
                <XCloseIcon size="sm" /> {localize("policy.denied", "Denied")}
              </>
            )}
          </span>
          <span className={canUploadSkill(policy) ? "ok" : "deny"}>
            {localize("policy.skillUploadLabel", "Skill upload:")}{" "}
            {canUploadSkill(policy) ? (
              <>
                <CheckIcon size="sm" /> {localize("policy.allowed", "Allowed")}
              </>
            ) : (
              <>
                <XCloseIcon size="sm" /> {localize("policy.denied", "Denied")}
              </>
            )}
          </span>
        </div>
      </div>

      {null}
      {policySections.map((Section) => (
        <Section key={Section.policySection.id} onToast={_onToast} />
      ))}
    </div>
  );
}
