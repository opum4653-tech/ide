/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType } from "react";
import { StatusBar, type StatusBarProps } from "@app/ui-shell";
import { useSlotComponent } from "./slotBridge";
import type { AppShellRuntime } from "./types";

export function AppStatusBar(_props: { runtime: AppShellRuntime }) {
  const Component = useSlotComponent<ComponentType<StatusBarProps>>(
    "shell.statusbar",
    StatusBar as unknown as ComponentType<StatusBarProps>,
  );
  return <Component left={[]} right={[]} />;
}
