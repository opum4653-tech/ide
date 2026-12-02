/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Settings2 } from "lucide-react";
import { memo } from "react";

import { IS_MACOS } from "@/lib/platform/platform";

import { TopbarActions } from "@ninide/ui-shell";

import { MainTopbarActions } from "./chrome";

export interface MainToolbarProps {
  sidebarCollapsed: boolean;
  onExpandSidebar(): void;
  title: string;
  sessionId: string | undefined;
  pinned?: boolean;
  onSessionsChanged(patch?: { pinned?: boolean; title?: string }): void;
  onOpenSettings(): void;
}

export const MainToolbar = memo(function MainToolbar({
  sidebarCollapsed,
  onExpandSidebar,
  title,
  sessionId,
  pinned,
  onSessionsChanged,
  onOpenSettings,
}: MainToolbarProps) {
  return (
    <div className="main-toolbar" role="toolbar" aria-label="Workspace actions">
      <div className="main-topbar__left">
        {IS_MACOS && (
          <MainTopbarActions
            sidebarCollapsed={sidebarCollapsed}
            onExpandSidebar={onExpandSidebar}
          />
        )}
        {sessionId && (
          <TopbarActions
            sessionId={sessionId}
            title={title}
            pinned={pinned}
            onSessionsChanged={onSessionsChanged}
          />
        )}
      </div>
      <div className="main-topbar__right">
        {IS_MACOS && (
          <button
            type="button"
            className="main-topbar__btn"
            aria-label="Settings"
            title="Settings"
            onClick={onOpenSettings}
          >
            <Settings2 size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
});
