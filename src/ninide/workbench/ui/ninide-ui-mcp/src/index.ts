 




















export { DiscoverPanel } from "./DiscoverPanel";
export { MarketplacePanel } from "./MarketplacePanel";
 
export { buildInstallPreflight, resolvePreflightAction } from "./install-preflight";
export type { InstallPreflight, PreflightItem, PreflightLevel, PreflightAction } from "./install-preflight";
export { InstallPreflightDialog } from "./InstallPreflightDialog";
export { NotifyChannelsPanel } from "./NotifyChannelsPanel";
export { NinIDEPluginPanel } from "./NinIDEPluginPanel";
export { PluginsPanel } from "./PluginsPanel";
export { ResourceCatalogPanel } from "./ResourceCatalogPanel";

declare module "@ninide/ui-slots" {
  interface SlotMap {
     



    "placeholder.discover": { kind: "single"; scope: "root" };
     



    "placeholder.marketplace": { kind: "single"; scope: "root" };
     



    "placeholder.notify-channels": { kind: "single"; scope: "root" };
     



    "placeholder.ninide-plugin": { kind: "single"; scope: "root" };
     



    "placeholder.plugins": { kind: "single"; scope: "root" };
     



    "placeholder.resource-catalog": { kind: "single"; scope: "root" };
  }
}
