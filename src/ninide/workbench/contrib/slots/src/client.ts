/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotCoreLike, UiRuntimeContext } from "./index";

export type { SlotCoreLike, UiRuntimeContext };

export function hasSlotCore(ctx: { slots?: unknown }): ctx is UiRuntimeContext & { slots: SlotCoreLike } {
  return !!ctx.slots && typeof (ctx.slots as SlotCoreLike).register === "function";
}
