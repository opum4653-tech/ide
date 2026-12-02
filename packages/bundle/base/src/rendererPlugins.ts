/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import type { RendererPlugin } from "@ninide/renderer-host";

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
        payload: { label, source: "ninide-bundle-base", hidden },
      });
    },
  };
}

export const rendererSidebarPlugin = contributionPlugin(
  "ninide-renderer-sidebar",
  "sidebar",
  "NinIDE Agent",

  true,
);

export const rendererComposerPlugin = contributionPlugin(
  "ninide-renderer-composer",
  "composer",
  "Ask NinIDE",
   
  true,
);

export const ninIDERendererPluginIndex: ReadonlyMap<string, RendererPlugin> = new Map([
  [rendererSidebarPlugin.name!, rendererSidebarPlugin],
  [rendererComposerPlugin.name!, rendererComposerPlugin],
]);
