/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createElement, type ReactNode } from "react";
import type { ChildrenDecl, SlotCoreLike, SlotKind, SlotScope } from "@ninide/ui-slots";

export interface SlotRegistrationOptions {
  name: string;
  kind?: SlotKind;
  scope?: SlotScope;
   
  key?: string;
   
  id?: string;
  order?: number;
  priority?: number;
  label?: string | (() => string);
  registrant?: string;
  children?: ChildrenDecl;
  select?: (owner: unknown) => unknown | null;
  inject?: unknown;
  store?: unknown;
  locale?: string;
  [key: string]: unknown;
}

export interface SlotEntry {
  options: SlotRegistrationOptions;
  component: unknown;
  registrant?: string;
}

interface SlotRecord {
  spec: { kind: SlotKind; scope: SlotScope; parent?: string };
  entries: SlotEntry[];
}

export interface SlotCoreHandle extends SlotCoreLike {
   
  declare(name: string, spec: { kind: SlotKind; scope: SlotScope }, parent?: string): void;
   
  entriesOfSlot(name: string): SlotEntry[];
   
  snapshot(): Array<{ name: string; spec: { kind: SlotKind; scope: SlotScope }; entries: SlotEntry[]; children: string[] }>;
   
  clear(): void;
   
  size(): number;
}

function normalizeOptions(
  raw: SlotRegistrationOptions,
  seq: number,
): SlotRegistrationOptions {
  const kind: SlotKind = raw.kind ?? "list";
  const scope: SlotScope = raw.scope ?? "root";
  const registrant = raw.registrant;
  const out: SlotRegistrationOptions = { ...raw, kind, scope };
  if (kind === "keyed") {
     
    out.key = raw.key ?? raw.id ?? `${registrant ?? "@anonymous"}#${seq}`;
  } else if (kind === "list") {
     
    out.id = raw.id ?? raw.key ?? `${registrant ?? "@anonymous"}#${seq}`;
  }
  return out;
}

function sameCell(kind: SlotKind, left: SlotRegistrationOptions, right: SlotRegistrationOptions): boolean {
  if (kind === "keyed") return (left.key ?? "") === (right.key ?? "");
  if (kind === "list") return (left.id ?? "") === (right.id ?? "");
  return true;
}

function orderOf(entry: SlotEntry): number {
  return entry.options.order ?? 0;
}

function priorityOf(entry: SlotEntry): number {
  return typeof entry.options.priority === "number" ? entry.options.priority : 0;
}

function singleWinner(entries: SlotEntry[]): SlotEntry | undefined {
  let winner: SlotEntry | undefined;
  for (const entry of entries) {
    if (!winner || priorityOf(entry) >= priorityOf(winner)) winner = entry;
  }
  return winner;
}

function sortEntries(entries: SlotEntry[]): SlotEntry[] {
  return entries.sort((left, right) => {
    const byPriority = priorityOf(left) - priorityOf(right);
    if (byPriority !== 0) return byPriority;
    return orderOf(left) - orderOf(right);
  });
}

export function createSlotCore(): SlotCoreHandle {
  const records = new Map<string, SlotRecord>();
  const listeners = new Map<string, Set<() => void>>();
   
  let seq = 0;

  records.set("root", { spec: { kind: "single", scope: "root" }, entries: [] });

  const ensure = (name: string, kind: SlotKind, scope: SlotScope, parent?: string): SlotRecord => {
    let rec = records.get(name);
    if (!rec) {
      rec = { spec: { kind, scope, ...(parent ? { parent } : {}) }, entries: [] };
      records.set(name, rec);
    }
    return rec;
  };

  const emit = (name: string): void => {
    const set = listeners.get(name);
    if (!set) return;
     
    for (const fn of [...set]) {
      try { fn(); } catch {   }
    }
  };

  const registerImpl = (raw: SlotRegistrationOptions, component: unknown): (() => void) => {
    if (!raw?.name) throw new Error("slot-core: registration name is required");
    const options = normalizeOptions(raw, seq++);
    const kind = options.kind as SlotKind;
    const scope = options.scope as SlotScope;
    const rec = ensure(options.name, kind, scope);

    if (raw.kind !== undefined && raw.kind !== rec.spec.kind) {
      // eslint-disable-next-line no-console
      console.warn(
        `[slot-core] slot "${options.name}" is already declared as ${rec.spec.kind}; ` +
          `ignoring ${raw.kind} registration from ${options.registrant ?? "@anonymous"}.`,
      );
      return () => {};
    }

    const entry: SlotEntry = {
      options,
      component,
      ...(options.registrant ? { registrant: options.registrant } : {}),
    };

    if (kind === "single") {

      rec.entries.push(entry);
    } else if (kind === "keyed") {
      const existing = rec.entries.find((e) => sameCell("keyed", e.options, options));
      if (existing && priorityOf(existing) > priorityOf(entry)) {
         
        return () => {};
      }
      if (existing) rec.entries.splice(rec.entries.indexOf(existing), 1);
      rec.entries.push(entry);
    } else if (kind === "chain") {
      rec.entries.push(entry);
      sortEntries(rec.entries);
    } else {
      const existing = rec.entries.find((e) => sameCell("list", e.options, options));
      if (existing) rec.entries.splice(rec.entries.indexOf(existing), 1);
      rec.entries.push(entry);
      sortEntries(rec.entries);
    }

    if (options.children) {
      for (const [childName, childSpec] of Object.entries(options.children)) {
        if (!childSpec) continue;
        ensure(childName, childSpec.kind, childSpec.scope, options.name);
      }
    }

    emit(options.name);

    let active = true;
    return () => {
      if (!active) return;
      active = false;
      const current = records.get(options.name);
      if (!current) return;
      const index = current.entries.indexOf(entry);
      if (index >= 0) current.entries.splice(index, 1);
      emit(options.name);
    };
  };

  const core: SlotCoreHandle = {
    register: registerImpl,
    declare(name, spec, parent) {
      ensure(name, spec.kind, spec.scope, parent);
      emit(name);
    },
    inject(_name, callback) {
      return callback();
    },
    entries(name) {
      const rec = records.get(name);
      if (!rec) return [];
      if (rec.spec.kind === "keyed") {
         
        const best = new Map<string, SlotEntry>();
        for (const entry of rec.entries) {
          const key = entry.options.key ?? "";
          const prev = best.get(key);
          if (!prev || priorityOf(entry) >= priorityOf(prev)) best.set(key, entry);
        }
        return [...best.values()].map((e) => e.component);
      }
      if (rec.spec.kind === "single") {
        const winner = singleWinner(rec.entries);
        return winner ? [winner.component] : [];
      }
      return rec.entries.map((e) => e.component);
    },
    entriesOfSlot(name) {
      const rec = records.get(name);
      return rec ? [...rec.entries] : [];
    },
    entryForKey(name, key) {
      const rec = records.get(name);
      if (!rec || rec.spec.kind !== "keyed") return undefined;
      let winner: SlotEntry | undefined;
      for (const entry of rec.entries) {
        if ((entry.options.key ?? "") !== key) continue;
        if (!winner || priorityOf(entry) >= priorityOf(winner)) winner = entry;
      }
      return winner?.component;
    },
    chain(name) {
      const rec = records.get(name);
      if (!rec || rec.spec.kind !== "chain") return undefined;
       
      const layer = [...rec.entries].sort((a, b) => priorityOf(a) - priorityOf(b));
      if (layer.length === 0) return undefined;
      type Cmp = (props: { children?: ReactNode }) => ReactNode;
      let inner: Cmp = ({ children }) => children ?? null;
      for (const entry of layer) {
        const Outer = entry.component as Cmp;
        const Next = inner;
        inner = ((props: { children?: ReactNode }) =>
          createElement(Outer as never, null, createElement(Next as never, null, props.children))) as Cmp;
      }
      return inner;
    },
    spec(name) {
      const rec = records.get(name);
      return rec ? ({ kind: rec.spec.kind, scope: rec.spec.scope } as never) : undefined;
    },
    subscribe(name, listener) {
      const set = listeners.get(name) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(name, set);
      return () => {
        set.delete(listener);
        if (set.size === 0) listeners.delete(name);
      };
    },
    snapshot() {
      return [...records.entries()].map(([name, rec]) => ({
        name,
        spec: { kind: rec.spec.kind, scope: rec.spec.scope },
        entries: [...rec.entries],
        children: [...records.entries()]
          .filter(([, child]) => child.spec.parent === name)
          .map(([childName]) => childName),
      }));
    },
    clear() {
      const names = [...records.keys()];
      for (const name of names) {
        if (name === "root") continue;
        records.delete(name);
      }
      records.get("root")!.entries.length = 0;
      for (const name of names) emit(name);
    },
    size() {
      return records.size - 1;
    },
  };

  return core;
}
