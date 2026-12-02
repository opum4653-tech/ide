/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KnowledgeBasePanel } from "@ninide/ui-files";
import {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  type LibrarySectionProps,
} from "../sectionContract";

export const KnowledgeSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.knowledge,
    label: "知识库",
    icon: "knowledge",
    order: 20,
    hint: "可插拔的本地知识源",
  },
  function KnowledgeSection({ onOpenKnowledge, onToast }: LibrarySectionProps) {
    return <KnowledgeBasePanel onOpen={onOpenKnowledge} onToast={onToast} />;
  },
);
