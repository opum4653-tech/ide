/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo } from "react";
import { useRendererContributions } from "@/lib/runtime/rendererPluginRuntime";
import { AssistantTopTabs, assistantPluginTabsFromContributions, ASSISTANT_TAB_SECTIONS } from "./AssistantTopTabs";

interface AssistantWorkbenchNavProps {
  activeRoute: string;
  onNavigate: (route: string) => void;
  onGoHome?: () => void;
  badgeByRoute?: Record<string, string | number>;
}

export function AssistantWorkbenchNav({ activeRoute, onNavigate, onGoHome, badgeByRoute }: AssistantWorkbenchNavProps) {
  const contributions = useRendererContributions("assistant");
  const pluginTabs = useMemo(() => assistantPluginTabsFromContributions(contributions), [contributions]);

  return (
    <nav className="assistant-workbench-nav" aria-label="Assistant workspace navigation">
      <AssistantTopTabs
        activeRoute={activeRoute}
        onNavigate={onNavigate}
        onGoHome={onGoHome}
        builtin={ASSISTANT_TAB_SECTIONS}
        pluginTabs={pluginTabs}
        badgeByRoute={badgeByRoute}
      />
    </nav>
  );
}
