/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSlotComponents, useSlotEntries, useSlotPayloads } from "@ninide/ui-runtime/client";
import type { SlotEntry } from "@ninide/ui-runtime/client";

/**
 * Resolve the first implementation of a workbench slot.
 *
 * @param name      Slot name, e.g. "sidebar" / "conversation"
 * @param fallback  Built-in fallback component when no plugin overrides the slot
 * @returns         Component to render
 */
export function useSlotComponent<T>(
  name: string,
  fallback: T,
): T {

  const components = useSlotComponents(name);
  const component = components[0];
  if (typeof component === "function") return component as unknown as T;
  return fallback;
}

export function useSlotList(name: string): readonly SlotEntry[] {
  return useSlotEntries(name);
}

export function useSlotPayloadValues<T>(name: string): readonly T[] {
  return useSlotPayloads<T>(name);
}

export function slotProviderOf(entries: readonly SlotEntry[]): string | undefined {
  return entries[0]?.registrant;
}
