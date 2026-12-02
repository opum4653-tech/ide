/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@ninide/nls";
import { extensionPolicyGet, extensionPolicySave } from "@ninide/ui-contract/pi-client";

export interface ExtensionPolicyEditorProps {
   
  initial?: { allowlistPackageNames: string[]; denylistPackageNames: string[] };
   
  onSaved?: (policy: { allowlistPackageNames: string[]; denylistPackageNames: string[] }) => void;
   
  onToast?: (message: string) => void;
}

function parseNames(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/\r?\n|,/)
        .map((entry) => entry.trim())
        .filter(Boolean),
    ),
  ];
}

export function ExtensionPolicyEditor({ initial, onSaved, onToast }: ExtensionPolicyEditorProps) {
  const [allowlist, setAllowlist] = useState(initial?.allowlistPackageNames.join("\n") ?? "");
  const [denylist, setDenylist] = useState(initial?.denylistPackageNames.join("\n") ?? "");
  const [status, setStatus] = useState<string>("");

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    void extensionPolicyGet()
      .then((policy) => {
        if (cancelled) return;
        setAllowlist(policy.allowlistPackageNames.join("\n"));
        setDenylist(policy.denylistPackageNames.join("\n"));
      })
      .catch(() => {
        if (!cancelled) setStatus(localize("settings.extensionPolicy.loadFailed", "Unable to read current extension policy"));
      });
    return () => {
      cancelled = true;
    };
  }, [initial]);

  const save = async () => {
    try {
      const result = await extensionPolicySave({
        allowlistPackageNames: parseNames(allowlist),
        denylistPackageNames: parseNames(denylist),
      });
      setStatus(localize("settings.extensionPolicy.saved", "Saved. Takes effect on next extension resolve."));
      onSaved?.(result.policy);
    } catch {
      setStatus(localize("settings.extensionPolicy.saveFailed", "Save failed"));
      onToast?.(localize("settings.extensionPolicy.saveToastFailed", "Failed to save extension policy"));
    }
  };

  return (
    <div className="extension-policy-editor" data-testid="extension-policy-editor">
      <label className="extension-policy-editor__field">
        <span className="extension-policy-editor__label">{localize("settings.extensionPolicy.allowlistLabel", "Allowlist")}</span>
        <textarea
          data-testid="extension-policy-allowlist"
          placeholder={localize("settings.extensionPolicy.allowlistPlaceholder", "One package name per line, e.g. pi-mcp-adapter")}
          value={allowlist}
          onChange={(event) => setAllowlist(event.target.value)}
        />
      </label>
      <label className="extension-policy-editor__field">
        <span className="extension-policy-editor__label">{localize("settings.extensionPolicy.denylistLabel", "Denylist")}</span>
        <textarea
          data-testid="extension-policy-denylist"
          placeholder={localize("settings.extensionPolicy.denylistPlaceholder", "One package name per line, e.g. pi-sketchy")}
          value={denylist}
          onChange={(event) => setDenylist(event.target.value)}
        />
      </label>
      <div className="extension-policy-editor__actions">
        <button type="button" data-testid="extension-policy-save" onClick={() => void save()}>
          {localize("settings.extensionPolicy.saveAndResolve", "Save & Re-resolve")}
        </button>
        {status && (
          <output data-testid="extension-policy-status">
            {status}
          </output>
        )}
      </div>
    </div>
  );
}
