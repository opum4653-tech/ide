/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, Suspense, useCallback, useEffect, useState } from "react";
import { installGlobalKeybindingDispatcher } from "@app/keybinding";
import { GlobalConfirmHost } from "@/components/GlobalConfirmHost";
import { AnnouncementCard, ToastNotifications } from "@app/primitives";
import {
  useAnnouncementStore,
  setServerAnnouncement,
  type ServerAnnouncement,
} from "@app/state/announcementStore";
import { getToastNotificationsEnabled } from "@app/settings";
import { invoke, listen } from "@app/platform/electronApi";
import type { AppShellRuntime } from "./types";
import { StartupLayout } from "../layout/StartupLayout";
import { IDELayout } from "../layout/IDELayout";
import type { LayoutMode } from "./startupState";
import { FeedbackGate } from "./FeedbackGate";
import { DataDirGate } from "./DataDirGate";
import { UpdateGate } from "./UpdateGate";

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

  const [layoutMode, setLayoutMode] = useState<LayoutMode>("startup");
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [toastNotificationsEnabled, setToastNotificationsEnabled] = useState<boolean>(() =>
    getToastNotificationsEnabled(),
  );
  const announcement = useAnnouncementStore((s) => s.active);
  const dismissAnnouncement = useAnnouncementStore((s) => s.dismissAnnouncement);

  useEffect(() => installGlobalKeybindingDispatcher(), []);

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

  const handleEnterWorkspace = useCallback((cwd?: string) => {
    if (cwd) {
      runtime.handleSelectWorkspace(cwd);
    }
    setOnboardingCompleted(true);
    setLayoutMode("ide");
  }, [runtime]);

  const handleCloseWorkspace = useCallback(() => {
    runtime.handleCloseWorkspace();
    setOnboardingCompleted(true);
    setLayoutMode("startup");
  }, [runtime]);

  return (
    <>
      {layoutMode === "startup" ? (
        <StartupLayout
          runtime={runtime}
          skipOnboarding={onboardingCompleted}
          onOnboardingComplete={() => setOnboardingCompleted(true)}
          onEnterWorkspace={handleEnterWorkspace}
        />
      ) : (
        <IDELayout runtime={runtime} onCloseWorkspace={handleCloseWorkspace} />
      )}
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
      <UpdateGate onToast={showToast} />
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
      <ToastNotifications entries={toastQueue} onDismiss={dismissToast} enabled={toastNotificationsEnabled} />
    </>
  );
});
