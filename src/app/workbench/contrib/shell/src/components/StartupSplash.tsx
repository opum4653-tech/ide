/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import logoMarkUrl from "@/assets/appLogo.svg";
import { APP_BRAND_NAME } from "@app/platform/app-version";

const DEFAULT_STAGES = [
  `Starting ${APP_BRAND_NAME} Workbench…`,
  "Initializing Rust Agent Core…",
  "Loading Workspace & Tools…",
  "Ready",
];

export interface StartupSplashProps {
  open: boolean;
  onComplete?: () => void;
  /** Real loading progress (0-100) driven by runtime resource initialization. */
  progress?: number;
  /** Real current initialization stage label. */
  stageLabel?: string;
  /** True when all required core resources have finished loading. */
  ready?: boolean;
  /** Fallback timer duration (ms) when real `ready` state is not supplied. */
  durationMs?: number;
}

export function StartupSplash({
  open,
  onComplete,
  progress: externalProgress,
  stageLabel,
  ready,
  durationMs = 1400,
}: StartupSplashProps) {
  const [fallbackStage, setFallbackStage] = useState(0);
  const [fallbackProgress, setFallbackProgress] = useState(0);

  const isResourceDriven = typeof ready === "boolean";

  useEffect(() => {
    if (!open || !isResourceDriven) return;
    if (!ready) return;
    const timer = window.setTimeout(() => {
      onComplete?.();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, isResourceDriven, ready, onComplete]);

  useEffect(() => {
    if (!open || isResourceDriven) {
      setFallbackStage(0);
      setFallbackProgress(0);
      return;
    }
    const stageInterval = durationMs / DEFAULT_STAGES.length;
    const tickMs = 40;
    let elapsed = 0;
    const id = window.setInterval(() => {
      elapsed += tickMs;
      const pct = Math.min(100, (elapsed / durationMs) * 100);
      setFallbackProgress(pct);
      const nextStage = Math.min(
        DEFAULT_STAGES.length - 1,
        Math.floor(elapsed / stageInterval),
      );
      setFallbackStage(nextStage);
      if (elapsed >= durationMs) {
        window.clearInterval(id);
        onComplete?.();
      }
    }, tickMs);
    return () => window.clearInterval(id);
  }, [open, isResourceDriven, durationMs, onComplete]);

  if (!open) return null;

  const displayProgress = Math.max(
    0,
    Math.min(100, isResourceDriven ? (externalProgress ?? (ready ? 100 : 25)) : fallbackProgress),
  );
  const displayStage =
    stageLabel ?? (isResourceDriven ? (ready ? "Ready" : DEFAULT_STAGES[1]) : DEFAULT_STAGES[fallbackStage]);

  return (
    <div className="startup-splash" role="status" aria-live="polite" aria-busy={!ready}>
      <div className="startup-splash__halo" aria-hidden="true" />
      <div className="startup-splash__content">
        <img
          src={logoMarkUrl}
          alt={APP_BRAND_NAME}
          className="startup-splash__logo"
          width={48}
          height={48}
          draggable={false}
        />
        <div
          className="startup-splash__progress"
          aria-label={`Loading ${Math.round(displayProgress)}%`}
        >
          <div
            className="startup-splash__progress-bar"
            style={{ width: `${displayProgress}%` }}
          />
        </div>
      </div>
    </div>
  );
}
