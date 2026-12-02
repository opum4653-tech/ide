/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";

export interface ExpertCardModel {
  id: string;
  name: string;
  role: string;
   
  chips: [string, string, string];
}

const DEFAULT_EXPERTS: readonly ExpertCardModel[] = [
  { id: "entrepreneurship-coach", name: "EntrepreneurshipCoach", role: "Startup coach, breaking down business hypotheses from 0 to 1", chips: ["Startup", "Coach", "Business"] },
  { id: "data-analytics-reporter", name: "DataAnalyticsReporter", role: "Data analyst, automated reporting and anomaly detection", chips: ["Analytics", "Reports", "Visuals"] },
  { id: "long-manuscript-expert", name: "LongManuscriptExpert", role: "Long-form writer, structured articles and whitepapers", chips: ["Writing", "Long-form", "Structured"] },
  { id: "ui-designer", name: "UiDesigner", role: "UI designer, design tokens and component specs", chips: ["Design", "UI", "Specs"] },
  { id: "frontend-developer", name: "FrontendDeveloper", role: "Frontend engineer, component systems and accessibility", chips: ["Frontend", "Engineering", "A11y"] },
  { id: "xiaohongshu-operations", name: "XiaohongshuOperationsExpert", role: "Social media strategist, viral hooks and post scripts", chips: ["Growth", "Social", "Hooks"] },
  { id: "equity-research", name: "EquityResearch", role: "Equity research, financials, valuation, and peer comps", chips: ["Research", "Equity", "Valuation"] },
  { id: "wechat-official-account", name: "WechatOfficialAccountExpert", role: "Editorial writer, layout and distribution optimization", chips: ["Editorial", "Editing", "Growth"] },
  { id: "game-designer", name: "GameDesigner", role: "Game designer, systems breakdown and economy balance", chips: ["Games", "Design", "Systems"] },
];

export interface ExpertsGridProps {
  experts?: readonly ExpertCardModel[];
  onSummon?: (id: string) => void;
}

export function ExpertsGrid({ experts = DEFAULT_EXPERTS, onSummon }: ExpertsGridProps) {
  return (
    <section className="experts-grid" aria-label={localize("experts.grid.ariaLabel", "Featured Experts (9-card 3-column grid)")}>
      {experts.map((expert) => (
        <article key={expert.id} className="expert-card" data-expert-id={expert.id}>
          <div className="expert-card__avatar" aria-hidden="true">
            <span className="expert-card__avatar-initial">{expert.name.slice(0, 1).toUpperCase()}</span>
          </div>
          <h4 className="expert-card__name">{expert.name}</h4>
          <p className="expert-card__role">{expert.role}</p>
          <div className="expert-card__chips">
            {expert.chips.map((chip) => (
              <span key={chip} className="expert-card__chip">
                {chip}
              </span>
            ))}
          </div>
          <button
            type="button"
            className="expert-card__summon"
            onClick={() => onSummon?.(expert.id)}
          >
            {localize("experts.grid.summon", "Summon")}
          </button>
        </article>
      ))}
    </section>
  );
}
