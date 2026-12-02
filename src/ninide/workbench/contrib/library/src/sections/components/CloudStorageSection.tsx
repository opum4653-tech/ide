/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { CloudStoragePanel } from "@ninide/ui-files";
import {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  type LibrarySectionProps,
} from "../../controller/sectionContract";

export const CloudStorageSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.cloud,
    label: localize("library.cloud.label", "Cloud Storage"),
    icon: "cloud",
    order: 30,
    hint: localize("library.cloud.hint", "Local folders / object storage sources"),
  },
  function CloudStorageSection({ onToast }: LibrarySectionProps) {
    return <CloudStoragePanel onToast={onToast} />;
  },
);
