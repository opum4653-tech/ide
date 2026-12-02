/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiRuntimeContext } from "@ninide/ui-slots";
import { Toast } from "../components/Toast";

// The official skeleton stylesheet is anchored here because this module is always
// preserved by the renderer build (see the `moduleSideEffects` rule in
// electron.vite.config.ts). Importing it only from a pure re-export module let the
// bundler drop the stylesheet, which left every skeleton unstyled and invisible.
import "react-loading-skeleton/dist/skeleton.css";

export function apply(ctx: UiRuntimeContext): () => void {
  const dispose = ctx.slots.register(
    { name: "notifications", kind: "list", scope: "root", registrant: "@ninide/ui-primitives" },
    Toast as never
  );
  return dispose;
}
