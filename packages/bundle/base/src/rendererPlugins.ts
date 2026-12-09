/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@app/cordis";
import type { RendererPlugin } from "@app/renderer-host";
import { product } from "@app/product";

function contributionPlugin(
  id: string,
  kind: "sidebar" | "composer",
  label: string,
  hidden = false,
): RendererPlugin & { id: string } {
  return {
    id,
    name: id,
    inject: ["rendererContributions"],
    apply: (ctx: Context) => {
      const registry = ctx.get("rendererContributions") as {
        register: (value: { kind: typeof kind; id: string; payload: Record<string, unknown> }) => () => void;
      };
      return registry.register({
        kind,
        id,
        payload: { label, source: "app-bundle-base", hidden },
      });
    },
  };
}

export const rendererSidebarPlugin = contributionPlugin(
  "app-renderer-sidebar",
  "sidebar",
  "App Agent",

  true,
);

export const rendererComposerPlugin = contributionPlugin(
  "app-renderer-composer",
  "composer",
  `Ask ${product.nameShort}`,
   
  true,
);

export const appRendererPluginIndex: ReadonlyMap<string, RendererPlugin> = new Map([
  [rendererSidebarPlugin.name!, rendererSidebarPlugin],
  [rendererComposerPlugin.name!, rendererComposerPlugin],
]);
