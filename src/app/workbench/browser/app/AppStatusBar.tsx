/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState, type ComponentType } from "react";
import { Check, Shield, ShieldAlert } from "lucide-react";
import { StatusBar, type StatusItem, type StatusBarProps } from "@app/ui-shell";
import { DropdownMenu } from "@app/ui-primitives";
import { useSlotComponent } from "./slotBridge";
import {
  piGetExecutionScope,
  piSetExecutionScope,
  type ExecutionScope,
} from "@app/ui-contract/pi-client";
import type { AppShellRuntime } from "./types";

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

export function AppStatusBar(_props: { runtime: AppShellRuntime }) {
  const [executionScope, setExecutionScope] = useState<ExecutionScope>("ask");
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);

  useEffect(() => {
    void piGetExecutionScope().then(setExecutionScope);
    const onScopeChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: ExecutionScope }>).detail;
      if (detail?.scope) {
        setExecutionScope(detail.scope);
      }
    };
    window.addEventListener("app:execution-scope-changed", onScopeChanged);
    return () => window.removeEventListener("app:execution-scope-changed", onScopeChanged);
  }, []);

  const left: StatusItem[] = [];

  const currentScopeMeta =
    SCOPE_OPTIONS.find((opt) => opt.id === executionScope) ?? SCOPE_OPTIONS[1];
  const ScopeIcon = executionScope === "full_access" ? ShieldAlert : Shield;

  const right: StatusItem[] = [
    {
      key: "scope",
      icon: <ScopeIcon size={13} strokeWidth={1.9} />,
      label: currentScopeMeta.label,
      title: `Execution Scope: ${currentScopeMeta.label} — ${currentScopeMeta.desc}`,
      renderWrapper: (triggerButton) => (
        <DropdownMenu
          open={scopeMenuOpen}
          onOpenChange={setScopeMenuOpen}
          onClose={() => setScopeMenuOpen(false)}
          preferredPosition="above"
          align="right"
          role="menu"
          ariaLabel="Execution Scope"
          trigger={triggerButton}
        >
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
                  setScopeMenuOpen(false);
                  if (opt.id === executionScope) return;
                  void piSetExecutionScope(opt.id).then(setExecutionScope);
                }}
              >
                <Icon size={14} />
                <span className="app-dropdown__item-label">{opt.label}</span>
                {active && <Check size={13} />}
              </button>
            );
          })}
        </DropdownMenu>
      ),
    },
  ];

  const Component = useSlotComponent<ComponentType<StatusBarProps>>(
    "shell.statusbar",
    StatusBar as unknown as ComponentType<StatusBarProps>,
  );
  return <Component left={left} right={right} />;
}
