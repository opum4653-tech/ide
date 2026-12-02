/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  ExpertTabIcon, SkillTabIcon, ConnectorTabIcon, RepoIcon,
} from "@ninide/ui-primitives/icons";

export type MarketTab = "experts" | "skills" | "connectors" | "plugins";

const TABS: { key: MarketTab; label: string; Icon: typeof ExpertTabIcon }[] = [
  { key: "experts", label: "Experts", Icon: ExpertTabIcon },
  { key: "skills", label: "Skills", Icon: SkillTabIcon },
  { key: "connectors", label: "Connectors", Icon: ConnectorTabIcon },
  { key: "plugins", label: "Marketplace", Icon: RepoIcon },
];

export const MARKET_TAB_KEYS: readonly MarketTab[] = TABS.map((tab) => tab.key);

export function MarketPills({
  active, onChange,
}: {
  active: MarketTab;
  onChange: (t: MarketTab) => void;
}) {
  return (
    <div className="um-pills" role="tablist" aria-label="Experts, skills, connectors, and marketplace">
      {TABS.map(({ key, label, Icon }) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={active === key}
          className={`um-pill${active === key ? " um-pill--active" : ""}`}
          onClick={() => onChange(key)}
        >
          <Icon size="sm" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
