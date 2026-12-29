/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";
import { SlotProvider } from "@app/runtime/client";
import { ThemeInitializer } from "@app/theme/client";
import { AppShell } from "@/app/AppShell";
import { useSlotComponent } from "@/app/slotBridge";
import { useAppShellRuntime } from "@/app/useAppShellRuntime";

function ShellWithRuntime() {
  const runtime = useAppShellRuntime();
  useEffect(() => {
    const dismiss = (window as unknown as { __dismissAppSplash?: () => void }).__dismissAppSplash;
    dismiss?.();
  }, []);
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
