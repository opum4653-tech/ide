/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { localize } from "@ninide/nls";
import { PracticeCases, SceneTabs } from "@ninide/ui-home";
import type { HomeModeId } from "@ninide/ui-shared";
import {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  type LibrarySectionProps,
} from "../../controller/sectionContract";

export const InspirationSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.inspiration,
    label: localize("library.inspiration.label", "Inspiration"),
    icon: "inspiration",
    order: 40,
    hint: localize("library.inspiration.hint", "Start from a template"),
  },
  function InspirationSection({ onLaunch, onToast }: LibrarySectionProps) {
    const [mode, setMode] = useState<HomeModeId>("working");
    return (
      <div data-testid="library-inspiration">
        <SceneTabs activeMode={mode} onChange={setMode} />
        <PracticeCases
          activeMode={mode}
          onSelectTemplate={(prompt) => {
            if (onLaunch) onLaunch(prompt);
            else onToast?.(localize("library.inspiration.launchHint", "Start a session from Home to launch this template."));
          }}
        />
      </div>
    );
  },
);
