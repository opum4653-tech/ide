/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { definePolicySection, type PolicySectionProps } from "./sectionContract";
import { ExtensionPolicyEditor } from "./ExtensionPolicyEditor";

export const ExtensionPolicySection = definePolicySection(
  { id: "extension-policy", order: 50 },
  function ExtensionPolicySection({ onToast }: PolicySectionProps) {
    return (
      <div className="policy-panel__section" data-testid="policy-section-extension-policy">
        <div className="policy-panel__section-title">插件策略(Pi 扩展准入)</div>
        <ExtensionPolicyEditor onToast={onToast} />
      </div>
    );
  },
);
