/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import { memo } from "react";
import { SidebarToggleIcon } from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";

export const RoutePending = memo(function RoutePending({
  label = "Loading",
}: {
  label?: string;
}) {
  return (
    <div
      className="route-pending"
      role="status"
      aria-label={label}
      aria-live="polite"
      aria-busy="true"
    >
      <Skeleton width={160} height={13} borderRadius={4} />
    </div>
  );
});

export interface MainTopbarActionsProps {
  sidebarCollapsed: boolean;
  onExpandSidebar(): void;
}

export const MainTopbarActions = memo(function MainTopbarActions({
  sidebarCollapsed,
  onExpandSidebar,
}: MainTopbarActionsProps) {
  if (!sidebarCollapsed) return null;
  return (
    <button
      className="main-topbar__btn"
      aria-label="Expand sidebar"
      title="Expand sidebar"
      onClick={onExpandSidebar}
    >
      <SidebarToggleIcon size="md" />
    </button>
  );
});

export interface MainTopbarCenterProps {
  onOpenSearch(): void;
}

export const MainTopbarCenter = memo(function MainTopbarCenter({
  onOpenSearch: _onOpenSearch,
}: MainTopbarCenterProps) {
  return null;
});

export const MacOSTitleBarPlaceholder = memo(function MacOSTitleBarPlaceholder({
  children,
}: {
  children?: ReactNode;
}) {
  return <div className="app-titlebar app-titlebar--macos">{children}</div>;
});

export interface InitNoticeProps {
  tone: "info" | "error";
  message: string;
  hint?: string;
}

export const InitNotice = memo(function InitNotice({ tone, message, hint }: InitNoticeProps) {
  return (
    <div className={`app__notice app__notice--${tone}`} role="status">
      {message}
      {hint && (
        <>
          <br />
          {hint}
        </>
      )}
    </div>
  );
});
