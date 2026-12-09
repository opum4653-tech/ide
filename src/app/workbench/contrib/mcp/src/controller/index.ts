/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { DiscoverPanel } from "../components/DiscoverPanel";
export { MarketplacePanel } from "../components/MarketplacePanel";
 
export { buildInstallPreflight, resolvePreflightAction } from "./installPreflight";
export type { InstallPreflight, PreflightItem, PreflightLevel, PreflightAction } from "./installPreflight";
export { InstallPreflightDialog } from "../components/InstallPreflightDialog";
export { NotifyChannelsPanel } from "../components/NotifyChannelsPanel";
export { AppPluginPanel } from "../components/AppPluginPanel";
export { PluginsPanel } from "../components/PluginsPanel";
export { ResourceCatalogPanel } from "../components/ResourceCatalogPanel";
export { CustomizePage } from "../components/CustomizePage";
export type { CustomizePageProps, CustomizeTab } from "../components/CustomizePage";

declare module "@app/ui-slots" {
  interface SlotMap {

    "placeholder.discover": { kind: "single"; scope: "root" };

    "placeholder.marketplace": { kind: "single"; scope: "root" };

    "placeholder.notify-channels": { kind: "single"; scope: "root" };

    "placeholder.app-plugin": { kind: "single"; scope: "root" };

    "placeholder.plugins": { kind: "single"; scope: "root" };

    "placeholder.resource-catalog": { kind: "single"; scope: "root" };

    "placeholder.customize": { kind: "single"; scope: "root" };
  }
}
