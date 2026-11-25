 














import { lazy, useCallback, useEffect, useMemo, useState, type ComponentType } from "react";

import { APP_RELEASES, WHATS_NEW_STORAGE_KEY, decideWhatsNew } from "@/lib/changelog/app-changelog";
import type { ChangelogRelease } from "@/lib/changelog/parse-changelog";
import { invoke } from "@/lib/platform/electron-api";
import { APP_VERSION } from "@/lib/platform/app-version";

import { useSlotComponent } from "./slot-bridge";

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
