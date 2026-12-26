/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@app/nls";
import { SparklesIcon, ShieldCheckIcon } from "@app/primitives/icons";
import {
  ninsorAgentSetThinkingLevel,
  ninsorAgentSetPermissionMode,
  type AppThinkingLevel,
  type AppPermissionMode,
} from "@app/contract/ninsorAgentClient";

const THINKING_OPTIONS: ReadonlyArray<{ value: AppThinkingLevel; label: string; title: string }> = [
  { value: "off", label: "Off", title: "Disable deep thinking" },
  { value: "low", label: "Low", title: "Light thinking" },
  { value: "medium", label: "Med", title: "Balanced thinking" },
  { value: "high", label: "High", title: "Deep thinking" },
];

const PERMISSION_OPTIONS: ReadonlyArray<{ value: AppPermissionMode; label: string; title: string }> = [
  { value: "agent", label: "Agent", title: "Agent: autonomous coding & tool execution" },
  { value: "plan", label: "Plan", title: "Plan: inspect and design before editing" },
  { value: "debug", label: "Debug", title: "Debug: root-cause analysis & diagnostics" },
  { value: "ask", label: "Ask", title: "Ask: read-only Q&A without file edits" },
];

interface SessionControlsProps {
  sessionId: string;
   
  initialThinkingLevel?: AppThinkingLevel;
   
  initialPermissionMode?: AppPermissionMode;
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
  const [thinking, setThinking] = useState<AppThinkingLevel>(initialThinkingLevel);
  const [perm, setPerm] = useState<AppPermissionMode>(initialPermissionMode);
  const [busy, setBusy] = useState<"thinking" | "permission" | null>(null);

  const reqRef = useRef(0);

  useEffect(() => {
    setThinking(initialThinkingLevel);
    setPerm(initialPermissionMode);
  }, [sessionId, initialThinkingLevel, initialPermissionMode]);

  const handleThinking = useCallback(
    async (next: AppThinkingLevel) => {
      if (next === thinking || busy) return;
      const ticket = ++reqRef.current;
      setBusy("thinking");
      setThinking(next);  
      try {
        const res = await ninsorAgentSetThinkingLevel(sessionId, next);
        const applied = res?.level ?? next;
        setThinking(applied);
        onToast?.(localize("shell.sessionControls.thinkingSwitched", "Thinking level switched to {0}", applied));
      } catch (e) {
        if (ticket === reqRef.current) setThinking(thinking);
        onToast?.(localize("shell.sessionControls.switchFailed", "Switch failed: {0}", e instanceof Error ? e.message : String(e)));
      } finally {
        if (ticket === reqRef.current) setBusy(null);
      }
    },
    [sessionId, thinking, busy, onToast],
  );

  const handlePerm = useCallback(
    async (next: AppPermissionMode) => {
      if (next === perm || busy) return;
      const ticket = ++reqRef.current;
      setBusy("permission");
      setPerm(next);
      try {
        await ninsorAgentSetPermissionMode(sessionId, next);
        onToast?.(localize("shell.sessionControls.permissionSwitched", "Permission mode switched to {0}", next));
      } catch (e) {
        if (ticket === reqRef.current) setPerm(perm);
        onToast?.(localize("shell.sessionControls.switchFailed", "Switch failed: {0}", e instanceof Error ? e.message : String(e)));
      } finally {
        if (ticket === reqRef.current) setBusy(null);
      }
    },
    [sessionId, perm, busy, onToast],
  );

  return (
    <div className="session-controls" role="toolbar" aria-label={localize("shell.sessionControls.toolbarAria", "Session controls")}>
      {showThinking && (
        <SegmentedControl
          icon={<SparklesIcon size="sm" />}
          label={localize("shell.sessionControls.thinkingLabel", "Thinking")}
          value={thinking}
          options={THINKING_OPTIONS}
          onChange={handleThinking}
          disabled={disabled || busy === "thinking"}
        />
      )}
      {showPermission && (
        <SegmentedControl
          icon={<ShieldCheckIcon size="sm" />}
          label={localize("shell.sessionControls.permissionLabel", "Mode")}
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
