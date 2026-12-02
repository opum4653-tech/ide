/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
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
        if (!cancelled) setStatus("无法读取当前扩展策略");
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
      setStatus("已保存,下次解析扩展时生效");
      onSaved?.(result.policy);
    } catch {
      setStatus("保存失败");
      onToast?.("扩展策略保存失败");
    }
  };

  return (
    <div className="extension-policy-editor" data-testid="extension-policy-editor">
      <label className="extension-policy-editor__field">
        <span className="extension-policy-editor__label">允许名单(allowlist)</span>
        <textarea
          data-testid="extension-policy-allowlist"
          placeholder="一行一个包名,例如 pi-mcp-adapter"
          value={allowlist}
          onChange={(event) => setAllowlist(event.target.value)}
        />
      </label>
      <label className="extension-policy-editor__field">
        <span className="extension-policy-editor__label">拒绝名单(denylist)</span>
        <textarea
          data-testid="extension-policy-denylist"
          placeholder="一行一个包名,例如 pi-sketchy"
          value={denylist}
          onChange={(event) => setDenylist(event.target.value)}
        />
      </label>
      <div className="extension-policy-editor__actions">
        <button type="button" data-testid="extension-policy-save" onClick={() => void save()}>
          保存并重新解析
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
