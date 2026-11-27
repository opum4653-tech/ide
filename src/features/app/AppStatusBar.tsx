 









import { useEffect, useRef, useState, type ComponentType } from "react";
import { Check, Eye, FolderLock, Shield, ShieldAlert } from "lucide-react";
import { StatusBar, type StatusItem, type StatusBarProps } from "@ninide/ui-shell";
import { DropdownMenu } from "@ninide/ui-primitives";
import { GlobalWarningDialog } from "@ninide/ui-dialogs";
import { useSlotComponent } from "./slot-bridge";
import { useThemeSnapshotV2 } from "@ninide/ui-theme/client";
import { useBridgeHealthStore } from "@/stores/bridge-health-store";
import {
  piGetExecutionScope,
  piSetExecutionScope,
  type ExecutionScope,
} from "@/lib/agent/pi-client";
import type { AppShellRuntime } from "./types";

const SCOPE_OPTIONS: ReadonlyArray<{
  id: ExecutionScope;
  label: string;
  desc: string;
  tone: StatusItem["tone"];
}> = [
  {
    id: "project_strict",
    label: "Project Strict",
    desc: "Locked inside added project folders only",
    tone: "ok",
  },
  {
    id: "project_ask",
    label: "Project Only (Ask)",
    desc: "Ask before accessing outside project folders",
    tone: "ok",
  },
  {
    id: "read_only",
    label: "Read-Only",
    desc: "Inspect files only; block edits and commands",
    tone: "busy",
  },
  {
    id: "desktop",
    label: "Full Desktop",
    desc: "Full access across all Windows folders",
    tone: "warn",
  },
];

export function AppStatusBar({ runtime }: { runtime: AppShellRuntime }) {
  const bridgeAvailable = useBridgeHealthStore((s) => s.available);
  const bridgeReason = useBridgeHealthStore((s) => s.reason);
  const hostCore = useBridgeHealthStore((s) => s.hostCore);
  const refresh = useBridgeHealthStore((s) => s.refresh);
  const themeSnap = useThemeSnapshotV2();
  const [executionScope, setExecutionScope] = useState<ExecutionScope>("project_ask");
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
  const [confirmDesktopOpen, setConfirmDesktopOpen] = useState(false);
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
  ];

  const currentScopeMeta =
    SCOPE_OPTIONS.find((opt) => opt.id === executionScope) ?? SCOPE_OPTIONS[1];
  const ScopeIcon =
    executionScope === "project_strict"
      ? FolderLock
      : executionScope === "read_only"
        ? Eye
        : executionScope === "desktop"
          ? ShieldAlert
          : Shield;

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
          const Icon =
            opt.id === "project_strict"
              ? FolderLock
              : opt.id === "read_only"
                ? Eye
                : opt.id === "desktop"
                  ? ShieldAlert
                  : Shield;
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
                if (opt.id === "desktop") {
                  setConfirmDesktopOpen(true);
                  return;
                }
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
      <GlobalWarningDialog
        open={confirmDesktopOpen}
        tone="warning"
        title="Enable Full Desktop?"
        description="Agents will be allowed to read, edit, and run commands anywhere on your Windows desktop outside added project folders."
        confirmLabel="Enable"
        cancelLabel="Cancel"
        onConfirm={() => {
          setConfirmDesktopOpen(false);
          void piSetExecutionScope("desktop").then(setExecutionScope);
        }}
        onCancel={() => setConfirmDesktopOpen(false)}
      />
    </>
  );
}
