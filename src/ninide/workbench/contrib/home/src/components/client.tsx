/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import type { SlotMap, UiRuntimeContext } from "@ninide/ui-slots";

export interface HomeProviderProps {
  children: ReactNode;
}

export function HomeProvider({ children }: HomeProviderProps) {
  return <>{children}</>;
}

declare module "@ninide/ui-slots" {
  interface SlotMap {
    /**
     * @deprecated Use `home` (single, session-maybe) — that is what the shell renders.
     *
     * The full landing page uses the `home` slot (consumed by `AppShell`, with
     * `@ninide/ui-settings` registering `HomePage` as the default implementation).
     * `home.page` describes the same UI surface with no consumers in this repo,
     * kept only to avoid breaking external plugin type references.
     */
    "home.page": {
      kind: "single";
      scope: "root";
      owner: object;
    };

  }
}

export function apply(ctx: UiRuntimeContext): () => void {
  const disposers: Array<() => void> = [];
  void ctx;
  return () => {
    for (const d of disposers) d();
  };
}
