/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo } from "react";
import type { HomeModeId } from "@ninide/ui-shared";
import { useT } from "@/lib/platform/localization";
import { AnimatedTabs } from "@ninide/ui-primitives";

interface SceneTabsProps {
  activeMode: HomeModeId;
  onChange: (mode: HomeModeId) => void;
}

const MODES: readonly HomeModeId[] = ["working", "coding", "design"] as const;

export function SceneTabs({ activeMode, onChange }: SceneTabsProps) {

  const working = useT("scene.modes.working");
  const coding = useT("scene.modes.coding");
  const design = useT("scene.modes.design");
  const labels = useMemo(() => ({ working, coding, design }), [working, coding, design]);

  return (
    <div className="scene-tabs-wrap">
      <AnimatedTabs
        items={MODES.map((mode) => ({
          id: mode,
          label: labels[mode],
        }))}
        activeId={activeMode}
        onChange={onChange}
      />
    </div>
  );
}
