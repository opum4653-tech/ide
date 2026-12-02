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
  const fallback = (label: string) => `${label}「${pluginName}」`;
  if (!result) {
    if (verb === "install") return fallback("已安装");
    if (verb === "uninstall") return fallback("已卸载");
    return fallback("已更新");
  }
  if (verb === "install") {
    if (result.piPriorityEnabled && result.capability) {
      return `✓ ${pluginName} 已安装。NinIDE 将优先使用原生 pi 实现 (capability: ${result.capability})。Cordis 兼容层已自动禁用,Next session 起生效。`;
    }
    return fallback("已安装");
  }
  if (verb === "update") {
    if (result.piPriorityEnabled && result.capability) {
      return `✓ ${pluginName} 已更新。NinIDE 将继续优先使用原生 pi 实现 (capability: ${result.capability})。Cordis 兼容层保持禁用。`;
    }
    return fallback("已更新");
  }
   
  if (result.piPriorityEnabledBefore && result.capability) {
    return `✓ ${pluginName} 已卸载。原 pi-priority 已被移除,NinIDE fallback (capability: ${result.capability}) 已恢复。`;
  }
  return fallback("已卸载");
}
