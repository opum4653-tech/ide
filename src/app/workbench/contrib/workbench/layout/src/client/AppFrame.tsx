/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState, useCallback, useEffect } from "react";
import type { ReactNode } from "react";
import {
  TitleBar,
  TopbarActions,
  TopbarTitle,
} from "@app/shell";
import { useUiRuntime } from "@app/runtime/client";
import { APP_VERSION } from "@app/platform/appVersion";

export interface AppFrameProps {
  children?: ReactNode;
   
  initialSidebarCollapsed?: boolean;
   
  initialDetailsOpen?: boolean;
}

export function AppFrame({
  initialSidebarCollapsed = false,
  initialDetailsOpen = false,
}: AppFrameProps) {
  const runtime = useUiRuntime();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(initialSidebarCollapsed);
  const [detailsOpen, setDetailsOpen] = useState(initialDetailsOpen);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((c) => !c);
  }, []);

  const toggleDetails = useCallback(() => {
    setDetailsOpen((o) => !o);
  }, []);

  const [, forceUpdate] = useState(0);
  useEffect(() => {
    const slots = runtime.slots;
    if (!slots.entries) return;
    if (typeof slots.subscribe !== "function") return;
    const tick = () => forceUpdate((n) => n + 1);
    const disposers = ["sidebar", "conversation", "details", "shell.overlay"]
      .map((name) => slots.subscribe?.(name, tick))
      .filter((dispose): dispose is () => void => typeof dispose === "function");
    return () => {
      for (const dispose of disposers) dispose();
    };
  }, [runtime]);

  const sidebarWidth = sidebarCollapsed ? 64 : 240;

  const sidebarEntries = runtime.slots.entries("sidebar");
  const conversationEntries = runtime.slots.entries("conversation");
  const detailsEntries = runtime.slots.entries("details");
  const overlayEntries = runtime.slots.entries("shell.overlay");

  const SidebarComp = sidebarEntries[0];
  const ConversationComp = conversationEntries[0];
  const DetailsComp = detailsEntries[0];

  return (
    <div className="app-frame">
      <header className="app-frame__header">
        <div className="app-frame__header-left">
          <TitleBar onPlaceholder={toggleSidebar} onGoHome={toggleDetails} />
        </div>
        <div className="app-frame__header-right">
          <TopbarTitle title="" appVersion={APP_VERSION} onRename={async () => {}} />
          <TopbarActions sessionId="" title="" />
        </div>
      </header>

      <main className={sidebarCollapsed ? "app-frame__main app-frame__main--collapsed" : "app-frame__main"}>
        <aside aria-label="Sidebar" className="app-frame__sidebar">
          {SidebarComp ? (
            renderSlotComponent(SidebarComp, { collapsed: sidebarCollapsed, width: sidebarWidth })
          ) : null}
        </aside>

        <section aria-label="Conversation" className="app-frame__conversation">
          {ConversationComp
            ? renderSlotComponent(ConversationComp, {})
            : null}
        </section>

      </main>

      {null}
      {DetailsComp ? renderSlotComponent(DetailsComp, { visible: detailsOpen }) : null}

      {overlayEntries.length > 0 ? (
        <div aria-label="Overlay" className="app-frame__overlay">
          {overlayEntries.map((entry: unknown, i: number) => (
            <div key={i} className="app-frame__overlay-item">
              {renderSlotComponent(entry, {})}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function renderSlotComponent(Comp: unknown, props: object) {
  if (typeof Comp === "function") {
    const C = Comp as React.ComponentType<Record<string, unknown>>;
    return <C {...(props as Record<string, unknown>)} />;
  }
  if (Comp && typeof Comp === "object" && "render" in Comp && typeof (Comp as { render?: () => ReactNode }).render === "function") {
    const R = Comp as unknown as { render: () => ReactNode };
    return R.render();
  }
  return null;
}
