/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AutomationTemplate } from "../controller/templateConfig";

export function AutomationTemplateGrid({
  sectionTitle,
  templates,
  onSelectTemplate,
}: {
  sectionTitle?: string;
  templates: AutomationTemplate[];
  onSelectTemplate: (template: AutomationTemplate) => void;
}) {
  return (
    <div className="atm-template-section atm-template-section--compact">
      {sectionTitle ? <div className="atm-section-title">{sectionTitle}</div> : null}
      <div className="atm-template-list atm-template-list--compact">
        {templates.map((template) => (
          <button
            key={template.id}
            type="button"
            className="atm-template-card atm-template-card--compact"
            onClick={() => onSelectTemplate(template)}
          >
            <span className="atm-template-compact-avatar">
              <template.Icon className="atm-template-compact-icon" />
            </span>
            <span className="atm-template-compact-texts">
              <span className="atm-template-compact-title" title={template.title}>
                {template.title}
              </span>
              <span className="atm-template-compact-desc" title={template.content}>
                {template.content}
              </span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
