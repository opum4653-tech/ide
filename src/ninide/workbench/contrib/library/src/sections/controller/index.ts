/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { MyFilesSection } from "../components/MyFilesSection";
export { KnowledgeSection } from "../components/KnowledgeSection";
export { CloudStorageSection } from "../components/CloudStorageSection";
export { InspirationSection } from "../components/InspirationSection";

import { MyFilesSection } from "../components/MyFilesSection";
import { KnowledgeSection } from "../components/KnowledgeSection";
import { CloudStorageSection } from "../components/CloudStorageSection";
import { InspirationSection } from "../components/InspirationSection";
import type { LibrarySectionComponent } from "../../controller/sectionContract";

export const LIBRARY_SECTIONS: readonly LibrarySectionComponent[] = [
  MyFilesSection,
  KnowledgeSection,
  CloudStorageSection,
  InspirationSection,
];
