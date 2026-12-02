/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { KnowledgeBasePanel } from "@ninide/ui-files";
import {
  LIBRARY_SECTION_IDS,
  defineLibrarySection,
  type LibrarySectionProps,
} from "../../controller/sectionContract";

export const KnowledgeSection = defineLibrarySection(
  {
    id: LIBRARY_SECTION_IDS.knowledge,
    label: localize("library.knowledge.label", "Knowledge Base"),
    icon: "knowledge",
    order: 20,
    hint: localize("library.knowledge.hint", "Pluggable local knowledge sources"),
  },
  function KnowledgeSection({ onOpenKnowledge, onToast }: LibrarySectionProps) {
    return <KnowledgeBasePanel onOpen={onOpenKnowledge} onToast={onToast} />;
  },
);
