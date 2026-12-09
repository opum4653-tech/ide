/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, Suspense, useCallback, useEffect, useState } from "react";
import { GlobalConfirmHost } from "@/components/GlobalConfirmHost";
import { StartupSplash } from "@app/ui-shell";
import { AnnouncementCard, Toast } from "@app/ui-primitives";
import {
  useAnnouncementStore,
  setServerAnnouncement,
  type ServerAnnouncement,
} from "@app/ui-state/announcement-store";
import { getToastNotificationsEnabled } from "@app/ui-settings";
import { invoke, listen } from "@app/platform/electron-api";
import type { AppShellRuntime } from "./types";
import { StartupLayout } from "../layout/StartupLayout";
import { IDELayout } from "../layout/IDELayout";
import { computeBootProgress } from "./startupBoot";
import type { LayoutMode } from "./startupState";
import { FeedbackGate } from "./FeedbackGate";
import { DataDirGate } from "./DataDirGate";

export const AppShell = memo(function AppShell({ runtime }: { runtime: AppShellRuntime }) {
  const {
    feedbackOpen,
    dataDirOpen,
    setFeedbackOpen,
    setDataDirOpen,
    toastQueue,
    dismissToast,
    showToast,
  } = runtime;

  const [splashOpen, setSplashOpen] = useState(true);
  const [bootTimedOut, setBootTimedOut] = useState(false);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("startup");
  const [toastNotificationsEnabled, setToastNotificationsEnabled] = useState<boolean>(() =>
    getToastNotificationsEnabled(),
  );
  const announcement = useAnnouncementStore((s) => s.active);
  const dismissAnnouncement = useAnnouncementStore((s) => s.dismissAnnouncement);

  useEffect(() => {
    const onToggle = (ev: Event) => {
      const enabled = (ev as CustomEvent<{ enabled?: boolean }>).detail?.enabled;
      if (typeof enabled === "boolean") {
        setToastNotificationsEnabled(enabled);
      } else {
        setToastNotificationsEnabled(getToastNotificationsEnabled());
      }
    };
    window.addEventListener("app:toast-notifications-changed", onToggle);
    return () => window.removeEventListener("app:toast-notifications-changed", onToggle);
  }, []);

  useEffect(() => {
    const onWindowAnnouncement = (ev: Event) => {
      const detail = (ev as CustomEvent<ServerAnnouncement | null>).detail;
      if (detail !== undefined) setServerAnnouncement(detail);
    };
    window.addEventListener("app:server-announcement", onWindowAnnouncement);
    let unlistenIpc: (() => void) | undefined;
    void listen<ServerAnnouncement | null>("app:server-announcement", (ev) => {
      if (ev?.payload !== undefined) setServerAnnouncement(ev.payload);
    }).then((fn) => {
      unlistenIpc = fn;
    }).catch(() => undefined);
    return () => {
      window.removeEventListener("app:server-announcement", onWindowAnnouncement);
      unlistenIpc?.();
    };
  }, []);

  useEffect(() => {
    if (!splashOpen) return;
    const timer = window.setTimeout(() => setBootTimedOut(true), 5000);
    return () => window.clearTimeout(timer);
  }, [splashOpen]);

  const bootState = computeBootProgress(runtime, bootTimedOut);

  const handleEnterWorkspace = useCallback((cwd?: string) => {
    if (cwd) {
      runtime.handleSelectWorkspace(cwd);
    }
    setLayoutMode("ide");
  }, [runtime]);

  const handleCloseWorkspace = useCallback(() => {
    runtime.handleCloseWorkspace();
    setLayoutMode("startup");
  }, [runtime]);

  return (
    <>
      {layoutMode === "startup" ? (
        <StartupLayout runtime={runtime} onEnterWorkspace={handleEnterWorkspace} />
      ) : (
        <IDELayout runtime={runtime} onCloseWorkspace={handleCloseWorkspace} />
      )}
      <StartupSplash
        open={splashOpen}
        progress={bootState.progress}
        stageLabel={bootState.stageLabel}
        ready={bootState.ready}
        onComplete={() => setSplashOpen(false)}
      />
      <Suspense fallback={null}>
        <FeedbackGate
          open={feedbackOpen}
          onClose={() => setFeedbackOpen(false)}
          onToast={showToast}
        />
        <DataDirGate
          open={dataDirOpen}
          onClose={() => setDataDirOpen(false)}
          onToast={showToast}
        />
      </Suspense>
      <GlobalConfirmHost />
      {announcement ? (
        <AnnouncementCard
          eyebrow={announcement.eyebrow}
          title={announcement.title}
          imageUrl={announcement.imageUrl}
          items={announcement.items}
          secondaryAction={
            announcement.secondaryAction
              ? {
                  label: announcement.secondaryAction.label,
                  onClick: () => {
                    const url = announcement.secondaryAction?.url;
                    if (url) void invoke("shell:open-external", { url });
                  },
                }
              : undefined
          }
          primaryAction={
            announcement.primaryAction
              ? {
                  label: announcement.primaryAction.label,
                  onClick: () => {
                    const url = announcement.primaryAction?.url;
                    if (url) void invoke("shell:open-external", { url });
                    dismissAnnouncement();
                  },
                }
              : undefined
          }
          onDismiss={dismissAnnouncement}
        />
      ) : null}
      {toastNotificationsEnabled ? <Toast entries={toastQueue} onDismiss={dismissToast} /> : null}
    </>
  );
});
