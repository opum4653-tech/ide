/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const TEMPLATES = [
  {
    id: "product-requirements",
    title: "Product Lifecycle",
    description: "End-to-end workflow from discovery to PRD, review, and milestone tracking.",
    chips: ["Planning", "PRD"],
  },
  {
    id: "market-research",
    title: "Market & Competitive Analysis",
    description: "Benchmarking features, comparative matrix, and strategic opportunities.",
    chips: ["Research", "Analysis"],
  },
  {
    id: "team-knowledge",
    title: "Team Knowledge Base",
    description: "Architecture blueprints, engineering standards, and RFC decision logs.",
    chips: ["Docs", "Architecture"],
  },
  {
    id: "project-delivery",
    title: "Project Delivery & Milestones",
    description: "Milestone management, deliverables checklist, and acceptance pipeline.",
    chips: ["Delivery", "Milestones"],
  },
  {
    id: "bug-tracking",
    title: "Issue & Bug Resolution",
    description: "Root cause autopsy, test reproduction, regression verification, and patch lifecycle.",
    chips: ["Debug", "Testing"],
  },
];

export interface ProjectTemplatesPanelProps {
  templates?: typeof TEMPLATES;
  onUseTemplate?: (id: string) => void;
}

export function ProjectTemplatesPanel({
  templates = TEMPLATES,
  onUseTemplate,
}: ProjectTemplatesPanelProps) {
  return (
    <div className="project-templates-panel" aria-label="Project Templates">
      <header className="project-templates-panel__header">
        <h2 className="project-templates-panel__title">Start from a Template</h2>
        <p className="project-templates-panel__subtitle">Production-ready project starter workflows</p>
      </header>
      <div className="project-templates-panel__grid">
        {templates.map((tpl) => (
          <article key={tpl.id} className="project-template-card" data-template-id={tpl.id}>
            <h3 className="project-template-card__title">{tpl.title}</h3>
            <p className="project-template-card__description">{tpl.description}</p>
            <div className="project-template-card__chips">
              {tpl.chips.map((chip) => (
                <span key={chip} className="project-template-card__chip">
                  {chip}
                </span>
              ))}
            </div>
            <button
              type="button"
              className="project-template-card__action"
              onClick={() => onUseTemplate?.(tpl.id)}
            >
              Use Template
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}
