/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { definePolicySection, type PolicySectionProps } from "../controller/sectionContract";
import { ExtensionAuditPanel } from "./ExtensionAuditPanel";

export const ExtensionAuditSection = definePolicySection(
  { id: "extension-audit", order: 60 },
  function ExtensionAuditSection(_props: PolicySectionProps) {
    return (
      <div className="policy-panel__section" data-testid="policy-section-extension-audit">
        {null}
        <ExtensionAuditPanel />
      </div>
    );
  },
);
