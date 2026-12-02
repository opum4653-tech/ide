/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Context } from "@ninide/cordis";
import type { RendererContributionRegistry } from "../src/index";

export const name = "workbuddy-example-sidebar";
export const inject = ["rendererContributions"] as const;

export function apply(ctx: Context, config?: { label?: string }): () => void {
  const registry = ctx.get("rendererContributions") as RendererContributionRegistry;
  const unregister = registry.register({
    kind: "sidebar",
    id: "example-sidebar",
    payload: { label: config?.label ?? "Example" },
  });
  return unregister;
}
