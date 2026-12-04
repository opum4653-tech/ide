/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SlotProvider } from "@ninide/ui-runtime/client";
import { ThemeInitializer } from "@ninide/ui-theme/client";
import { AppShell } from "@/app/AppShell";
import { useSlotComponent } from "@/app/slotBridge";
import { useAppShellRuntime } from "@/app/useAppShellRuntime";

function ShellWithRuntime() {
  const runtime = useAppShellRuntime();
  return <AppShell runtime={runtime} />;
}

function RootSurface() {
  const Component = useSlotComponent("root", ShellWithRuntime);
  return <Component />;
}

export default function App() {
  return (
    <SlotProvider>
      <ThemeInitializer />
      <RootSurface />
      {null}
    </SlotProvider>
  );
}
