/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Check, ChevronDown, Shield, ShieldAlert } from "lucide-react";
import { DropdownMenu } from "@app/primitives";
import { useSessionStore } from "@app/state/sessionStore";
import {
  ninsorAgentGetExecutionScope,
  ninsorAgentSetExecutionScope,
  type ExecutionScope,
} from "@app/contract/ninsorAgentClient";

const SCOPE_OPTIONS: ReadonlyArray<{
  id: ExecutionScope;
  label: string;
  desc: string;
}> = [
  {
    id: "full_access",
    label: "Full Access",
    desc: "Full access for all tools and terminal commands without asking",
  },
  {
    id: "ask",
    label: "Ask",
    desc: "Ask for permission before running commands or modifying files",
  },
];

export function ExecutionScopePicker({
  preferredPosition = "below",
  onToast,
}: {
  preferredPosition?: "above" | "below";
  onToast?: (msg: string) => void;
}) {
  const sessionId = useSessionStore((s) => s.sessionId);
  const [executionScope, setExecutionScope] = useState<ExecutionScope>("ask");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void ninsorAgentGetExecutionScope(sessionId).then((next) => {
      if (!cancelled) {
        setExecutionScope(next);
      }
    });
    const onScopeChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: ExecutionScope; sessionId?: string | null }>).detail;
      if (!detail?.scope) return;
      if (detail.sessionId && sessionId && detail.sessionId !== sessionId) return;
      setExecutionScope(detail.scope);
    };
    window.addEventListener("app:execution-scope-changed", onScopeChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("app:execution-scope-changed", onScopeChanged);
    };
  }, [sessionId]);

  const currentScopeMeta =
    SCOPE_OPTIONS.find((opt) => opt.id === executionScope) ?? SCOPE_OPTIONS[1]!;
  const TriggerIcon = executionScope === "full_access" ? ShieldAlert : Shield;

  return (
    <div className="wb-composer-meta__control">
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        trigger={
          <button
            type="button"
            className="wb-composer-meta__btn"
            aria-label={`Execution scope: ${currentScopeMeta.label}`}
            title={`Execution Scope: ${currentScopeMeta.label} — ${currentScopeMeta.desc}`}
          >
            <TriggerIcon
              size={11}
              strokeWidth={1.75}
              className="wb-composer-meta__icon"
              aria-hidden="true"
            />
            <span className="wb-composer-meta__label">{currentScopeMeta.label}</span>
            <ChevronDown
              size={10}
              strokeWidth={1.75}
              className="wb-composer-meta__arrow"
              aria-hidden="true"
            />
          </button>
        }
        className="wb-composer-meta__menu"
        preferredPosition={preferredPosition}
        align="left"
        role="menu"
        ariaLabel="Execution Scope"
      >
        <div className="model-selector__section">Execution Scope</div>
        {SCOPE_OPTIONS.map((opt) => {
          const active = opt.id === executionScope;
          const Icon = opt.id === "full_access" ? ShieldAlert : Shield;
          return (
            <button
              key={opt.id}
              type="button"
              className={
                "app-dropdown__item" + (active ? " app-dropdown__item--active" : "")
              }
              onClick={() => {
                setOpen(false);
                if (opt.id === executionScope) return;
                void ninsorAgentSetExecutionScope(opt.id, sessionId)
                  .then(setExecutionScope)
                  .catch((error) => {
                    onToast?.(
                      error instanceof Error
                        ? error.message.replace(/^Error:\s*/, "")
                        : String(error),
                    );
                  });
              }}
            >
              <span className="app-dropdown__item-icon" aria-hidden="true">
                <Icon size={14} strokeWidth={1.75} />
              </span>
              <span className="app-dropdown__item-label">{opt.label}</span>
              {active && (
                <span className="app-dropdown__item-check" aria-hidden="true">
                  <Check size={13} strokeWidth={2} />
                </span>
              )}
            </button>
          );
        })}
      </DropdownMenu>
    </div>
  );
}
