/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { lazy, useCallback, useEffect, useMemo, useState, type ComponentType } from "react";

import { APP_RELEASES, WHATS_NEW_STORAGE_KEY, decideWhatsNew } from "@/lib/changelog/appChangelog";
import type { ChangelogRelease } from "@/lib/changelog/parseChangelog";
import { invoke } from "@/lib/platform/electronApi";
import { APP_VERSION } from "@/lib/platform/appVersion";

import { useSlotComponent } from "./slotBridge";

const WhatsNewCard = lazy(() =>
  import("@ninide/ui-onboarding").then((m) => ({ default: m.WhatsNewCard })),
);

const CHANGELOG_URL = "https://github.com/ninide/ninide/blob/main/CHANGELOG.md";

function readLastSeen(): string | null {
  try {
    return window.localStorage.getItem(WHATS_NEW_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeLastSeen(version: string): void {
  try {
    window.localStorage.setItem(WHATS_NEW_STORAGE_KEY, version);
  } catch {
     
  }
}

export function WhatsNewGate() {
  const [release, setRelease] = useState<ChangelogRelease | null>(null);

  useEffect(() => {
    const lastSeen = readLastSeen();
    const decision = decideWhatsNew(APP_VERSION, lastSeen);
    if (!lastSeen) {
       
      const first = APP_RELEASES[0];
      if (first) writeLastSeen(first.version);
      return;
    }
    if (decision.show && decision.release) setRelease(decision.release);
  }, []);

  const dismiss = useCallback(() => {
    setRelease((current) => {
      if (current) writeLastSeen(current.version);
      return null;
    });
  }, []);

  const openChangelog = useCallback(() => {
    void invoke("shell:open-external", CHANGELOG_URL).catch(() => {
       
    });
  }, []);

  const Fallback = useMemo(
    () => WhatsNewCard as unknown as ComponentType<Record<string, unknown>>,
    [],
  );
  const Card = useSlotComponent<ComponentType<Record<string, unknown>>>(
    "onboarding.whats-new",
    Fallback,
  );

  if (!release) return null;

  return (
    <div className="whats-new-gate" data-testid="whats-new-gate">
      <Card
        version={release.version}
        releasedAt={release.date}
        items={release.items}
        onDismiss={dismiss}
        onOpenChangelog={openChangelog}
      />
    </div>
  );
}
