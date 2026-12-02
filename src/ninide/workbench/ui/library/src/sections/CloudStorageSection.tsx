/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CloudStoragePanel } from "@ninide/ui-files";
import {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  type LibrarySectionProps,
} from "../sectionContract";

export const CloudStorageSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.cloud,
    label: "云存储",
    icon: "cloud",
    order: 30,
    hint: "本地目录 / 对象存储源",
  },
  function CloudStorageSection({ onToast }: LibrarySectionProps) {
    return <CloudStoragePanel onToast={onToast} />;
  },
);
