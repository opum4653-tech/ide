/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";

export type { SlotMap };

export { ExpertsPanel } from "../components/ExpertsPanel";
export { ExpertsGrid } from "../components/ExpertsGrid";
export type { ExpertsGridProps, ExpertCardModel } from "../components/ExpertsGrid";
export { MarketPills, MARKET_TAB_KEYS } from "../components/MarketHeader";
export type { MarketTab } from "../components/MarketHeader";

export { ExpertsTab } from "../experts/ExpertsTab";
export { ExpertCard } from "../experts/ExpertCard";
export { ExpertDetailModal } from "../experts/ExpertDetailModal";
export { FeaturedScenes } from "../experts/FeaturedScenes";
export { MyExpertsEmpty } from "../experts/MyExpertsEmpty";

export { SkillsTab } from "../skills/SkillsTab";
export { SkillCatalogCard } from "../skills/SkillCatalogCard";
export { SkillCard } from "../skills/SkillCard";
export { SkillDetailModal } from "../skills/SkillDetailModal";
export { ImportSkillModal } from "../skills/ImportSkillModal";

export { ConnectorsTab } from "../connectors/ConnectorsTab";
export type { ConnectorAuthState } from "../connectors/ConnectorsTab";
export { ConnectorCard } from "../connectors/ConnectorCard";
export { ConnectorDetailModal } from "../connectors/ConnectorDetailModal";
export { ConnectorTokenForm } from "../connectors/ConnectorTokenForm";
export { ConnectorAuthModal } from "../connectors/ConnectorAuthModal";
export { ConnectorQrModal } from "../connectors/ConnectorQrModal";
export { McpModal } from "../connectors/McpModal";
export { McpConfigEditor } from "../connectors/McpConfigEditor";

export { ConnectorIcon } from "../shared/components/ConnectorIcon";
export { LetterAvatar } from "../shared/components/LetterAvatar";
export { ThumbImg } from "../shared/components/ThumbImg";
export { Chip, SegmentTabs, ScrollRow } from "../shared/components/ui";

export { CONNECTOR_LIST } from "../data/connectorsCatalog";
export { FEATURED_SCENES } from "../data/featuredScenes";
export { SKILL_CATEGORIES } from "../data/skillsCatalog";

declare module "@ninide/ui-slots" {
  interface SlotMap {
    "experts.panel": { kind: "single"; scope: "root" };

    "placeholder.experts": { kind: "single"; scope: "root" };
  }
}
