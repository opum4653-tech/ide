/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";

import type { PermissionAction, PermissionRule } from "@ninide/auth-permission";

import {
  formatRule,
  PERMISSION_ACTIONS,
  PERMISSION_MODES,
  type PermissionMode,
  type PermissionOverrideDialogProps,
} from "./types.js";

export function PermissionOverrideDialog(props: PermissionOverrideDialogProps) {
  const { open, sessionId, currentMode, rules, onClose, onApply } = props;

  const [mode, setMode] = useState<PermissionMode>(currentMode);
  const [localRules, setLocalRules] = useState<PermissionRule[]>(rules);

  useEffect(() => {
    if (open) {
      setMode(currentMode);
      setLocalRules(rules);
    }
  }, [open, currentMode, rules]);

  if (!open) return null;

  const handleToggle = (idx: number, nextAction: PermissionAction) => {
    setLocalRules((prev) => prev.map((r, i) => (i === idx ? { ...r, action: nextAction } : r)));
  };

  const handleApply = async () => {
    await onApply({ mode, rules: localRules });
    onClose();
  };

  return (

    <div
      className="permission-override-overlay"
      role="presentation"
      data-testid="permission-override-dialog"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="permission-override-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="permission-override-title"
      >
        <header className="permission-override-modal__header">
          <h2 id="permission-override-title">本次会话权限覆盖</h2>
          <p className="permission-override-modal__session">
            会话: <code data-testid="permission-override-session-id">{sessionId ?? "(无)"}</code>
          </p>
          <p className="permission-override-modal__hint">
            关闭此对话框或会话结束都会自动回退到全局设置。
          </p>
        </header>

        <section className="permission-override-modal__mode">
          <label htmlFor="permission-override-mode">默认模式</label>
          <select
            id="permission-override-mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as PermissionMode)}
            data-testid="permission-override-mode-select"
          >
            {PERMISSION_MODES.map((m) => (
              <option key={m} value={m}>{describeMode(m)}</option>
            ))}
          </select>
        </section>

        <section className="permission-override-modal__rules">
          <h3>规则覆盖({localRules.length})</h3>
          {localRules.length === 0 ? (
            <p className="permission-override-modal__empty">当前无规则</p>
          ) : (
            <table data-testid="permission-override-rules-table">
              <thead>
                <tr>
                  <th>工具</th>
                  <th>模式</th>
                  <th>动作</th>
                </tr>
              </thead>
              <tbody>
                {localRules.map((rule, idx) => (
                  <tr key={idx} data-testid={`permission-override-rule-${idx}`}>
                    <td>{rule.tool}</td>
                    <td>{rule.pattern ?? "—"}</td>
                    <td>
                      <select
                        value={rule.action}
                        onChange={(e) => handleToggle(idx, e.target.value as PermissionAction)}
                        aria-label={`规则 ${formatRule(rule)} 的动作`}
                        data-testid={`permission-override-rule-action-${idx}`}
                      >
                        {PERMISSION_ACTIONS.map((a) => (
                          <option key={a} value={a}>{describeAction(a)}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <footer className="permission-override-modal__footer">
          <button type="button" onClick={onClose} data-testid="permission-override-cancel">取消</button>
          <button
            type="button"
            className="permission-override-modal__apply"
            onClick={() => void handleApply()}
            data-testid="permission-override-apply"
          >
            应用到本次会话
          </button>
        </footer>
      </div>
    </div>
  );
}

function describeAction(action: PermissionAction): string {
  switch (action) {
    case "allow": return "允许";
    case "deny": return "拒绝";
    case "ask": return "询问";
  }
}

function describeMode(mode: PermissionMode): string {
  switch (mode) {
    case "agent": return "Agent";
    case "plan": return "Plan";
    case "debug": return "Debug";
    case "ask": return "Ask";
  }
}
