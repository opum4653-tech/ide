/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { PracticeCases, SceneTabs } from "@ninide/ui-home";
import type { HomeModeId } from "@ninide/ui-shared";
import {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  type LibrarySectionProps,
} from "../sectionContract";

export const InspirationSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.inspiration,
    label: "灵感",
    icon: "inspiration",
    order: 40,
    hint: "从模板开始你的第一步",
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
            else onToast?.("当前入口不支持直接发起会话,请从首页开始。");
          }}
        />
      </div>
    );
  },
);
