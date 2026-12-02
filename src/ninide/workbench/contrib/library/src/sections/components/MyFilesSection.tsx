/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { MyFilesPanel } from "@ninide/ui-files";
import { defineLibrarySection, type LibrarySectionProps } from "../../controller/sectionContract";
import { LIBRARY_SECTION_IDS } from "../../controller/sectionContract";

export const MyFilesSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.files,
    label: localize("library.files.label", "My Files"),
    icon: "files",
    order: 10,
    hint: localize("library.files.hint", "Task outputs and local files"),
  },
  function MyFilesSection({ cwd, onToast }: LibrarySectionProps) {
    return <MyFilesPanel cwd={cwd} onToast={onToast} />;
  },
);
