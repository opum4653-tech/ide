/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState, type ComponentType } from "react";
import { Check, ScanSearch, Shield, ShieldAlert } from "lucide-react";
import { StatusBar, type StatusItem, type StatusBarProps } from "@ninide/ui-shell";
import { DropdownMenu } from "@ninide/ui-primitives";
import { useSlotComponent } from "./slotBridge";
import { useThemeSnapshotV2 } from "@ninide/ui-theme/client";
import { useBridgeHealthStore } from "@/stores/bridgeHealthStore";
import {
  normalizeProjectAnalysisKey,
  useProjectAnalysisStore,
} from "@ninide/ui-state/project-analysis-store";
import {
  piAnalyzeWorkspace,
  piGetExecutionScope,
  piSetExecutionScope,
  type ExecutionScope,
} from "@ninide/ui-contract/pi-client";
import type { AppShellRuntime } from "./types";

const SCOPE_OPTIONS: ReadonlyArray<{
  id: ExecutionScope;
  label: string;
  desc: string;
  tone: StatusItem["tone"];
}> = [
  {
    id: "full_access",
    label: "Full Access",
    desc: "Full access for all tools and terminal commands without asking",
    tone: "warn",
  },
  {
    id: "ask",
    label: "Ask",
    desc: "Ask for permission before running commands or modifying files",
    tone: "ok",
  },
];

export function AppStatusBar({ runtime }: { runtime: AppShellRuntime }) {
  const bridgeAvailable = useBridgeHealthStore((s) => s.available);
  const bridgeReason = useBridgeHealthStore((s) => s.reason);
  const hostCore = useBridgeHealthStore((s) => s.hostCore);
  const refresh = useBridgeHealthStore((s) => s.refresh);
  const themeSnap = useThemeSnapshotV2();
  const activeCwd = useProjectAnalysisStore((s) => s.activeCwd) ?? runtime.selectedWorkspaceCwd ?? null;
  const activeKey = activeCwd ? normalizeProjectAnalysisKey(activeCwd) : "";
  const projectAnalysis = useProjectAnalysisStore((s) => (activeKey ? s.byCwd[activeKey] ?? null : null));
  const [executionScope, setExecutionScope] = useState<ExecutionScope>("ask");
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
  const scopeAnchorRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    void piGetExecutionScope().then(setExecutionScope);
    const onScopeChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: ExecutionScope }>).detail;
      if (detail?.scope) {
        setExecutionScope(detail.scope);
      }
    };
    window.addEventListener("ninide:execution-scope-changed", onScopeChanged);
    return () => window.removeEventListener("ninide:execution-scope-changed", onScopeChanged);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => refresh(), 5_000);
    return () => window.clearInterval(id);
  }, [refresh]);

  const init = runtime.init;
  const initError = runtime.initError;
  const initState = initError ? "error" : init ? "ready" : "idle";

  const hostCoreDegraded = hostCore?.mode === "degraded" || hostCore?.mode === "unavailable";
  const bridgeItem: StatusItem = hostCoreDegraded
    ? {
        key: "bridge",
        tone: "error",
        label: `Core Degraded (${hostCore?.crashes ?? 0} crashes)`,
        title: `host-core ${hostCore?.mode ?? "unavailable"}${hostCore?.lastReason ? `: ${hostCore.lastReason}` : ""} — fallback to built-in implementation`,
        onClick: refresh,
      }
    : {
        key: "bridge",
        tone: bridgeAvailable ? "ok" : "error",
        label: bridgeAvailable ? "Core Connected" : `Core Offline${bridgeReason ? ` (${bridgeReason})` : ""}`,
        title: bridgeAvailable ? "Electron bridge available" : bridgeReason ?? "bridge unavailable",
        onClick: refresh,
      };

  const analysisItem: StatusItem | null = (() => {
    if (!activeCwd || !projectAnalysis || projectAnalysis.phase === "idle") return null;
    const triggerReanalyze = () => {
      useProjectAnalysisStore.getState().markAnalyzing(activeCwd, projectAnalysis.projectName);
      void piAnalyzeWorkspace(activeCwd, true)
        .then((snap) => useProjectAnalysisStore.getState().applySnapshot(snap))
        .catch(() => undefined);
    };
    if (projectAnalysis.phase === "analyzing") {
      return {
        key: "project-analysis",
        tone: "busy",
        icon: <ScanSearch size={12} strokeWidth={1.9} />,
        label: `Analyzing ${projectAnalysis.projectName}…`,
        title: `Analyzing workspace: ${activeCwd}`,
      };
    }
    if (projectAnalysis.phase === "error") {
      return {
        key: "project-analysis",
        tone: "warn",
        icon: <ScanSearch size={12} strokeWidth={1.9} />,
        label: "Analyze project",
        title: projectAnalysis.error ?? "Click to analyze workspace",
        onClick: triggerReanalyze,
      };
    }
    return {
      key: "project-analysis",
      tone: "ok",
      icon: <Check size={12} strokeWidth={2.2} />,
      label: `Analyzed ${projectAnalysis.projectName} (${projectAnalysis.fileCount} files)`,
      title: `Analyzed in ${projectAnalysis.durationMs}ms · ${projectAnalysis.stack.join(", ") || "Workspace"}${projectAnalysis.git ? ` · ${projectAnalysis.git.branch}` : ""} — Click to re-analyze`,
      onClick: triggerReanalyze,
    };
  })();

  const left: StatusItem[] = [
    bridgeItem,
    {
      key: "agent",
      tone: initState === "ready" ? "ok" : initState === "error" ? "error" : "busy",
      label:
        initState === "ready"
          ? "Agent Ready"
          : initState === "error"
            ? "Agent Init Failed"
            : "Agent Starting",
      title: initError ?? "Pi AgentSession",
    },
    ...(analysisItem ? [analysisItem] : []),
  ];

  const currentScopeMeta =
    SCOPE_OPTIONS.find((opt) => opt.id === executionScope) ?? SCOPE_OPTIONS[1];
  const ScopeIcon = executionScope === "full_access" ? ShieldAlert : Shield;

  const right: StatusItem[] = [
    {
      key: "scope",
      tone: currentScopeMeta.tone,
      icon: <ScopeIcon size={13} strokeWidth={1.9} />,
      label: currentScopeMeta.label,
      title: `Execution Scope: ${currentScopeMeta.label} — ${currentScopeMeta.desc}`,
      onClick: () => setScopeMenuOpen((prev) => !prev),
    },
    {
      key: "theme",
      icon: <span className="codicon codicon-color-mode" />,
      label: themeSnap.currentName === "ninide-dark" ? "Dark mode" : "Light mode",
      title: `Appearance: ${themeSnap.currentName === "ninide-dark" ? "Dark" : "Light"}`,
    },
  ];

  const Component = useSlotComponent<ComponentType<StatusBarProps>>(
    "shell.statusbar",
    StatusBar as unknown as ComponentType<StatusBarProps>,
  );
  return (
    <>
      <span
        ref={scopeAnchorRef}
        aria-hidden="true"
        style={{
          position: "fixed",
          right: 110,
          bottom: 24,
          width: 1,
          height: 1,
          pointerEvents: "none",
        }}
      />
      <Component left={left} right={right} />
      <DropdownMenu
        open={scopeMenuOpen}
        anchorRef={scopeAnchorRef}
        onClose={() => setScopeMenuOpen(false)}
        preferredPosition="above"
        align="right"
        role="menu"
        ariaLabel="Execution Scope"
      >
        {SCOPE_OPTIONS.map((opt) => {
          const active = opt.id === executionScope;
          const Icon = opt.id === "full_access" ? ShieldAlert : Shield;
          return (
            <button
              key={opt.id}
              type="button"
              className={
                "ninide-dropdown__item" + (active ? " ninide-dropdown__item--active" : "")
              }
              onClick={() => {
                setScopeMenuOpen(false);
                if (opt.id === executionScope) return;
                void piSetExecutionScope(opt.id).then(setExecutionScope);
              }}
            >
              <Icon size={14} />
              <span className="ninide-dropdown__item-label">{opt.label}</span>
              {active && <Check size={13} />}
            </button>
          );
        })}
      </DropdownMenu>
    </>
  );
}
