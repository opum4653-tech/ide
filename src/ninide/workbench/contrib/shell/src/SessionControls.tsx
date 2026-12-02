/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { SparklesIcon, ShieldCheckIcon } from "@ninide/ui-primitives/icons";
import {
  piSetThinkingLevel,
  piSetPermissionMode,
  type NinIDEThinkingLevel,
  type NinIDEPermissionMode,
} from "@ninide/ui-contract/pi-client";

const THINKING_OPTIONS: ReadonlyArray<{ value: NinIDEThinkingLevel; label: string; title: string }> = [
  { value: "off", label: "关", title: "关闭深度思考" },
  { value: "low", label: "低", title: "轻度思考" },
  { value: "medium", label: "中", title: "中度思考" },
  { value: "high", label: "高", title: "深度思考" },
];

const PERMISSION_OPTIONS: ReadonlyArray<{ value: NinIDEPermissionMode; label: string; title: string }> = [
  { value: "agent", label: "Agent", title: "Agent: autonomous coding & tool execution" },
  { value: "plan", label: "Plan", title: "Plan: inspect and design before editing" },
  { value: "debug", label: "Debug", title: "Debug: root-cause analysis & diagnostics" },
  { value: "ask", label: "Ask", title: "Ask: read-only Q&A without file edits" },
];

interface SessionControlsProps {
  sessionId: string;
   
  initialThinkingLevel?: NinIDEThinkingLevel;
   
  initialPermissionMode?: NinIDEPermissionMode;
  onToast?: (msg: string) => void;
   
  disabled?: boolean;
   
  showThinking?: boolean;

  showPermission?: boolean;
}

export const SessionControls = memo(function SessionControls({
  sessionId,
  initialThinkingLevel = "medium",
  initialPermissionMode = "agent",
  onToast,
  disabled = false,
  showThinking = true,
  showPermission = true,
}: SessionControlsProps) {
  const [thinking, setThinking] = useState<NinIDEThinkingLevel>(initialThinkingLevel);
  const [perm, setPerm] = useState<NinIDEPermissionMode>(initialPermissionMode);
  const [busy, setBusy] = useState<"thinking" | "permission" | null>(null);

  const reqRef = useRef(0);

  useEffect(() => {
    setThinking(initialThinkingLevel);
    setPerm(initialPermissionMode);
  }, [sessionId, initialThinkingLevel, initialPermissionMode]);

  const handleThinking = useCallback(
    async (next: NinIDEThinkingLevel) => {
      if (next === thinking || busy) return;
      const ticket = ++reqRef.current;
      setBusy("thinking");
      setThinking(next);  
      try {
        await piSetThinkingLevel(sessionId, next);
        onToast?.(`思考档位已切换为 ${next}`);
      } catch (e) {
        if (ticket === reqRef.current) setThinking(thinking);
        onToast?.(`切换失败:${e instanceof Error ? e.message : String(e)}`);
      } finally {
        if (ticket === reqRef.current) setBusy(null);
      }
    },
    [sessionId, thinking, busy, onToast],
  );

  const handlePerm = useCallback(
    async (next: NinIDEPermissionMode) => {
      if (next === perm || busy) return;
      const ticket = ++reqRef.current;
      setBusy("permission");
      setPerm(next);
      try {
        await piSetPermissionMode(sessionId, next);
        onToast?.(`权限模式已切换为 ${next}`);
      } catch (e) {
        if (ticket === reqRef.current) setPerm(perm);
        onToast?.(`切换失败:${e instanceof Error ? e.message : String(e)}`);
      } finally {
        if (ticket === reqRef.current) setBusy(null);
      }
    },
    [sessionId, perm, busy, onToast],
  );

  return (
    <div className="session-controls" role="toolbar" aria-label="会话控制">
      {showThinking && (
        <SegmentedControl
          icon={<SparklesIcon size="sm" />}
          label="思考"
          value={thinking}
          options={THINKING_OPTIONS}
          onChange={handleThinking}
          disabled={disabled || busy === "thinking"}
        />
      )}
      {showPermission && (
        <SegmentedControl
          icon={<ShieldCheckIcon size="sm" />}
          label="权限"
          value={perm}
          options={PERMISSION_OPTIONS}
          onChange={handlePerm}
          disabled={disabled || busy === "permission"}
        />
      )}
    </div>
  );
});

interface SegmentedControlProps<T extends string> {
  icon?: React.ReactNode;
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; title: string }>;
  onChange: (next: T) => void;
  disabled?: boolean;
}

function SegmentedControl<T extends string>({
  icon,
  label,
  value,
  options,
  onChange,
  disabled,
}: SegmentedControlProps<T>) {
  return (
    <div
      className={"session-controls__segment" + (disabled ? " session-controls__segment--disabled" : "")}
      role="radiogroup"
      aria-label={label}
    >
      {icon && <span className="session-controls__icon" aria-hidden="true">{icon}</span>}
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            title={opt.title}
            className={
              "session-controls__chip" + (active ? " session-controls__chip--active" : "")
            }
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
