/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState, useCallback, useEffect } from "react";
import type { ReactNode } from "react";
import {
  TitleBar,
  TopbarActions,
  TopbarTitle,
} from "@ninide/ui-shell";
import { useUiRuntime } from "@ninide/ui-runtime/client";
import { APP_VERSION } from "@ninide/platform/app-version";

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
    <div
      className="app-frame"
      style={{
        display: "grid",
        gridTemplateRows: "auto 1fr",
        height: "100vh",
        background: "var(--wb-bg-primary)",
        color: "var(--wb-fg-primary)",
      }}
    >
      <header
        style={{
          display: "grid",
          gridTemplateColumns: "1fr auto",
          alignItems: "center",
          padding: "0 12px",
          borderBottom: "1px solid var(--wb-border)",
          background: "var(--wb-bg-secondary)",
          minHeight: 36,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <TitleBar onPlaceholder={toggleSidebar} onGoHome={toggleDetails} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <TopbarTitle title="" appVersion={APP_VERSION} onRename={async () => {}} />
          <TopbarActions sessionId="" title="" />
        </div>
      </header>

      <main
        style={{
          display: "grid",
          gridTemplateColumns: `${sidebarWidth}px 1fr`,
          overflow: "hidden",
          transition: "grid-template-columns 0.18s",
        }}
      >
        <aside
          aria-label="Sidebar"
          style={{
            borderRight: "1px solid var(--wb-border)",
            background: "var(--wb-bg-secondary)",
            overflow: "auto",
          }}
        >
          {SidebarComp ? (
            renderSlotComponent(SidebarComp, { collapsed: sidebarCollapsed, width: sidebarWidth })
          ) : null}
        </aside>

        <section
          aria-label="Conversation"
          style={{
            overflow: "hidden",
            background: "var(--wb-bg-primary)",
          }}
        >
          {ConversationComp
            ? renderSlotComponent(ConversationComp, {})
            : null}
        </section>

      </main>

      {null}
      {DetailsComp ? renderSlotComponent(DetailsComp, { visible: detailsOpen }) : null}

      {overlayEntries.length > 0 ? (
        <div
          aria-label="Overlay"
          style={{
            position: "fixed",
            inset: 0,
            pointerEvents: "none",
            zIndex: 100,
          }}
        >
          {overlayEntries.map((entry: unknown, i: number) => (
            <div key={i} style={{ pointerEvents: "auto" }}>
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
