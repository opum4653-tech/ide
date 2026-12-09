/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@app/ui-slots";
import { DiscoverPanel } from "./DiscoverPanel";
import { MarketplacePanel } from "./MarketplacePanel";
import { NotifyChannelsPanel } from "./NotifyChannelsPanel";
import { AppPluginPanel } from "./AppPluginPanel";
import { PluginsPanel } from "./PluginsPanel";
import { ResourceCatalogPanel } from "./ResourceCatalogPanel";
import { CustomizePage } from "./CustomizePage";

const PANELS = [
  { name: "placeholder.discover", component: DiscoverPanel as never },
  { name: "placeholder.marketplace", component: MarketplacePanel as never },
  { name: "placeholder.notify-channels", component: NotifyChannelsPanel as never },
  { name: "placeholder.app-plugin", component: AppPluginPanel as never },
  { name: "placeholder.plugins", component: PluginsPanel as never },
  { name: "placeholder.resource-catalog", component: ResourceCatalogPanel as never },
  { name: "placeholder.customize", component: CustomizePage as never },
];

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers = PANELS.map((p) =>
    ctx.slots.register(
      { name: p.name, kind: "single", scope: "root", registrant: "@app/ui-mcp" },
      p.component as never
    )
  );
  return () => { for (let i = disposers.length - 1; i >= 0; i--) disposers[i](); };
}
