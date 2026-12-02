/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";
import type { LibraryPageProps, LibrarySectionProps } from "./sectionContract";

export type { SlotMap };

export { LibraryPage } from "../components/LibraryPage";
export type { LibraryPageProps, LibrarySectionProps };
export {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  readLibrarySectionMeta,
} from "./sectionContract";
export type {
  LibrarySectionComponent,
  LibrarySectionIconId,
  LibrarySectionMeta,
} from "./sectionContract";
export {
  CloudStorageSection,
  InspirationSection,
  KnowledgeSection,
  LIBRARY_SECTIONS,
  MyFilesSection,
} from "../sections/controller";

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "placeholder.library": {
      kind: "single";
      scope: "root";
      owner: LibraryPageProps;
    };

    "library.section": {
      kind: "list";
      scope: "root";
      owner: LibrarySectionProps;
    };
  }
}
