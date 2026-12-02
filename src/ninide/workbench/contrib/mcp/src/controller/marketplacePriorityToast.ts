/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface MarketplacePriorityToastInput {
  piPriorityEnabled?: boolean;
  piPriorityEnabledBefore?: boolean;
  capability?: string;
}

export type MarketplaceVerb = "install" | "uninstall" | "update";

export function describeMarketplaceResult(
  pluginName: string,
  verb: MarketplaceVerb,
  result: MarketplacePriorityToastInput | null | undefined,
): string {
  const fallback = (label: string) => `${label} "${pluginName}"`;
  if (!result) {
    if (verb === "install") return fallback("Installed");
    if (verb === "uninstall") return fallback("Uninstalled");
    return fallback("Updated");
  }
  if (verb === "install") {
    if (result.piPriorityEnabled && result.capability) {
      return `✓ ${pluginName} installed. NinIDE will prioritize the native implementation (capability: ${result.capability}). Cordis compatibility layer disabled automatically; takes effect next session.`;
    }
    return fallback("Installed");
  }
  if (verb === "update") {
    if (result.piPriorityEnabled && result.capability) {
      return `✓ ${pluginName} updated. NinIDE will continue prioritizing the native implementation (capability: ${result.capability}). Cordis compatibility layer remains disabled.`;
    }
    return fallback("Updated");
  }
   
  if (result.piPriorityEnabledBefore && result.capability) {
    return `✓ ${pluginName} uninstalled. Native priority override removed and built-in NinIDE fallback (capability: ${result.capability}) restored.`;
  }
  return fallback("Uninstalled");
}
