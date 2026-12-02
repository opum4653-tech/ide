/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useSlotComponents, useSlotEntries, useSlotPayloads } from "@ninide/ui-runtime/client";
import type { SlotEntry } from "@ninide/ui-runtime/client";

/**
 * 从内核取一个 slot 的首个实现。
 *
 * @param name      slot 名，例如 "sidebar" / "conversation"
 * @param fallback  内核里没有该 slot 时使用的内置组件
 * @returns         应渲染的组件（内核实现优先，否则 fallback）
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
