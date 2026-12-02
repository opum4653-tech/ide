/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type SlotKind = "list" | "keyed";
export type SlotScope = "root" | "session";

export interface SlotRecord {
  name: string;
  kind: SlotKind;
  scope: SlotScope;
  payload: unknown;
}

const slots = new Map<string, SlotRecord[]>();

export function registerSlot(
  name: string,
  kind: SlotKind,
  scope: SlotScope,
  payload: unknown
): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("ninide:register-slot", { detail: { name, kind, scope, payload } })
    );
  }
  const existing = slots.get(name) ?? [];
  existing.push({ name, kind, scope, payload });
  slots.set(name, existing);
}

export function unregisterSlot(name: string, predicate?: (p: unknown) => boolean): void {
  const existing = slots.get(name);
  if (!existing) return;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ninide:unregister-slot", { detail: { name } }));
  }
  const next = predicate ? existing.filter((r) => !predicate(r.payload)) : [];
  if (next.length === 0) slots.delete(name);
  else slots.set(name, next);
}

export function listSlots<T = unknown>(name: string): T[] {
  return (slots.get(name) ?? []).map((r) => r.payload as T);
}

export function useSlot<T = unknown>(_name: string, _selector?: (items: T[]) => T): T[] {
   
  return listSlots<T>(_name);
}

export function clearAllSlots(): void {
  slots.clear();
}
