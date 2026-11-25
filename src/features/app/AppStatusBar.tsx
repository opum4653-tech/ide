 









import { useEffect, type ComponentType } from "react";
import { StatusBar, type StatusItem, type StatusBarProps } from "@ninide/ui-shell";
import { useSlotComponent } from "./slot-bridge";
import { useThemeSnapshotV2 } from "@ninide/ui-theme/client";
import { useBridgeHealthStore } from "@/stores/bridge-health-store";
import { APP_VERSION } from "@/lib/platform/app-version";
import type { AppShellRuntime } from "./types";

export function AppStatusBar({ runtime }: { runtime: AppShellRuntime }) {
  const bridgeAvailable = useBridgeHealthStore((s) => s.available);
  const bridgeReason = useBridgeHealthStore((s) => s.reason);
  const hostCore = useBridgeHealthStore((s) => s.hostCore);
  const refresh = useBridgeHealthStore((s) => s.refresh);
  const themeSnap = useThemeSnapshotV2();

   
   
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

  const right: StatusItem[] = [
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
  return <Component left={left} right={right} />;
}
