/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, Suspense, useCallback, useEffect, useState } from "react";
import { GlobalConfirmHost } from "@/components/GlobalConfirmHost";
import { StartupSplash } from "@ninide/ui-shell";
import { Toast } from "@ninide/ui-primitives";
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
      <Toast entries={toastQueue} onDismiss={dismissToast} />
    </>
  );
});
