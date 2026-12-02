/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { MyFilesPanel } from "@ninide/ui-files";
import { defineLibrarySection, type LibrarySectionProps } from "../sectionContract";
import { LIBRARY_SECTION_IDS } from "../sectionContract";

export const MyFilesSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.files,
    label: "我的文件",
    icon: "files",
    order: 10,
    hint: "任务成果与本地文件",
  },
  function MyFilesSection({ cwd, onToast }: LibrarySectionProps) {
    return <MyFilesPanel cwd={cwd} onToast={onToast} />;
  },
);
