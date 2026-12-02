/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { MyFilesSection } from "./MyFilesSection";
export { KnowledgeSection } from "./KnowledgeSection";
export { CloudStorageSection } from "./CloudStorageSection";
export { InspirationSection } from "./InspirationSection";

import { MyFilesSection } from "./MyFilesSection";
import { KnowledgeSection } from "./KnowledgeSection";
import { CloudStorageSection } from "./CloudStorageSection";
import { InspirationSection } from "./InspirationSection";
import type { LibrarySectionComponent } from "../sectionContract";

export const LIBRARY_SECTIONS: readonly LibrarySectionComponent[] = [
  MyFilesSection,
  KnowledgeSection,
  CloudStorageSection,
  InspirationSection,
];
