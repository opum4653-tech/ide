/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { definePolicySection, type PolicySectionProps } from "../controller/sectionContract";
import { ExtensionPolicyEditor } from "./ExtensionPolicyEditor";

export const ExtensionPolicySection = definePolicySection(
  { id: "extension-policy", order: 50 },
  function ExtensionPolicySection({ onToast }: PolicySectionProps) {
    return (
      <div className="policy-panel__section" data-testid="policy-section-extension-policy">
        <div className="policy-panel__section-title">{localize("settings.extensionPolicy.sectionTitle", "Extension Policy (Pi Extension Admission)")}</div>
        <ExtensionPolicyEditor onToast={onToast} />
      </div>
    );
  },
);
