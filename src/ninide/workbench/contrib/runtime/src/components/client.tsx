/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  createContext,
  createElement,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  RendererPluginLoader,
  type RendererPlugin,
  type RendererPluginEntry,
} from "@ninide/renderer-host";
import { Context as CordisContext } from "@ninide/cordis";
import { ThemeProvider, getOrCreateThemeService } from "@ninide/ui-theme/client";
import { I18nProvider, getOrCreateLocaleService } from "@ninide/ui-locale/client";
import type { SessionRecord, WorkspaceRecord, Observable, UiRuntime } from "../controller/index";
import type { UiPlugin, SlotCoreLike, UiRuntimeContext, SlotKind, SlotScope } from "@ninide/ui-slots";
import { BUILTIN_UI_APPLIES } from "../controller/builtinApplies";
import { serializeBuiltinUiSlotTrack } from "../controller/slotPluginManifest";
import { createSlotCore, type SlotCoreHandle, type SlotEntry } from "../controller/slotCore";

export type { SlotEntry, SlotCoreHandle, SlotRegistrationOptions } from "../controller/slotCore";

function createSessionsStore(): Observable<readonly SessionRecord[]> & {
  list(): readonly SessionRecord[];
  get(id: string): SessionRecord | undefined;
  set(records: readonly SessionRecord[]): void;
} {
  const listeners = new Set<() => void>();
  let records: readonly SessionRecord[] = [];
  let byId = new Map<string, SessionRecord>();
  const update = (next: readonly SessionRecord[]) => {
    records = next;
    byId = new Map(next.map((r) => [r.id, r]));
    for (const fn of listeners) fn();
  };
  return {
    getSnapshot: () => records,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    list: () => records,
    get: (id) => byId.get(id),
    set: update,
  };
}

function createWorkspacesStore(): Observable<readonly WorkspaceRecord[]> & {
  set(records: readonly WorkspaceRecord[]): void;
} {
  const listeners = new Set<() => void>();
  let records: readonly WorkspaceRecord[] = [];
  const update = (next: readonly WorkspaceRecord[]) => {
    records = next;
    for (const fn of listeners) fn();
  };
  return {
    getSnapshot: () => records,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    set: update,
  };
}

function buildUiRuntime(): UiRuntime {

  const slots: SlotCoreHandle = createSlotCore();

  const sessions = createSessionsStore();
  const workspaces = createWorkspacesStore();

  const runtime: UiRuntime = {
    slots,
    sessions,
    workspaces,
    session: (id) => sessions.get(id),
    registerBuiltinUi: async (plugin) => {
      return await applyOne(slots, plugin);
    },
    applyRemotePlugin: async (plugin) => {
      return await applyOne(slots, plugin);
    },
    dispose: () => {
       
    },
  };

  return runtime;
}

async function applyOne(slots: SlotCoreLike, plugin: UiPlugin | RendererPlugin): Promise<() => Promise<void>> {
  if (!plugin || typeof plugin !== "object") {
    throw new Error("ui-runtime: plugin must be an object with apply()");
  }
  const apply = (plugin as UiPlugin).apply;
  if (typeof apply !== "function") {
    throw new Error("ui-runtime: plugin.apply is not a function");
  }

  const ctx = getRuntimeContext();
  const disposer = await Promise.resolve(apply(ctx as never, undefined));
  return async () => { await Promise.resolve(disposer?.()); };
}

function makeEvents() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  return {
    on(name: string, listener: (...args: unknown[]) => void) {
      let s = listeners.get(name);
      if (!s) { s = new Set(); listeners.set(name, s); }
      s.add(listener);
      return () => { s!.delete(listener); };
    },
    emit(name: string, ...args: unknown[]) {
      const s = listeners.get(name);
      if (!s) return;
      for (const fn of s) try { fn(...args); } catch {   }
    },
  };
}

function makeFallbackSlotCore(): SlotCoreHandle { return createSlotCore(); }

const RuntimeCtx = createContext<UiRuntime | null>(null);

let singleton: UiRuntime | null = null;
export function getOrCreateSingleton(): UiRuntime {
  if (!singleton) singleton = buildUiRuntime();
  return singleton;
}

let builtinRegistered = false;
let lastRegisteredCount = 0;

export interface BuiltinUiPackageReport {
   
  pkg: string;
   
  ok: boolean;
   
  slotsRegistered: number;
   
  slotNames: string[];
   
  durationMs: number;
   
  error?: string;
}

let lastReport: readonly BuiltinUiPackageReport[] = [];

export function getRuntime(): UiRuntime {
  return getOrCreateSingleton();
}

export function lastRegisteredPackageCount(): number {
  return lastRegisteredCount;
}

export function lastRegisteredReport(): readonly BuiltinUiPackageReport[] {
  return lastReport;
}

const IMPLICIT_ROOT_SLOT = "root";

export interface MicrokernelSlotRow {
  name: string;
  kind: string;
  scope: string;
   
  entries: number;
   
  registrants: readonly string[];

  implicitRoot: boolean;
}

export interface MicrokernelSnapshot {

  slotCount: number;
   
  snapshotRows: number;
   
  packages: readonly BuiltinUiPackageReport[];
   
  failedPackages: number;
   
  slots: readonly MicrokernelSlotRow[];

  emptySlots: readonly string[];
}

export function microkernelSnapshot(): MicrokernelSnapshot {
  const runtime = getRuntime();
  const raw = runtime.slots as SlotCoreHandle;
  const rawRows = typeof raw.snapshot === "function" ? raw.snapshot() : [];
  const rows: MicrokernelSlotRow[] = rawRows.map((row) => ({
    name: row.name,
    kind: row.spec.kind,
    scope: row.spec.scope,
    entries: row.entries.length,
    registrants: row.entries.map((e) => e.registrant ?? "(unknown)"),
    implicitRoot: row.name === IMPLICIT_ROOT_SLOT,
  }));
  const packages = lastReport;
  return {
    slotCount: typeof raw.size === "function" ? raw.size() : rows.filter((r) => !r.implicitRoot).length,
    snapshotRows: rows.length,
    packages,
    failedPackages: packages.filter((row) => !row.ok).length,
    slots: [...rows].sort((a, b) => a.name.localeCompare(b.name)),
    emptySlots: rows
      .filter((row) => row.entries === 0 && !row.implicitRoot)
      .map((row) => row.name)
      .sort(),
  };
}

export function __makeTestSlotCore(): SlotCoreHandle {
  return createSlotCore();
}

let builtinDisposer: BuiltinUiRegistration | null = null;

export function SlotProvider({ children, runtime: runtimeProp }: { children: ReactNode; runtime?: UiRuntime }) {
   
  const runtime = useMemo(() => runtimeProp ?? getOrCreateSingleton(), [runtimeProp]);
  useEffect(() => {
    if (builtinRegistered) return;
    builtinRegistered = true;
     
    builtinDisposer = registerAllBuiltinUis();
    return () => {
      builtinDisposer?.dispose();
      builtinDisposer = null;
      builtinRegistered = false;
    };
  }, []);
  return createElement(
    ThemeProvider,
    null,
    createElement(
      I18nProvider,
      null,
      createElement(RuntimeCtx.Provider, { value: runtime }, children)
    )
  );
}

export function useUiRuntime(): UiRuntime {
  const v = useContext(RuntimeCtx);
  if (!v) throw new Error("useUiRuntime must be used inside <SlotProvider>");
  return v;
}

export function useUiRuntimeOptional(): UiRuntime | undefined {
  return useContext(RuntimeCtx) ?? undefined;
}

export function useUiRuntimeHook(): UiRuntime { return useUiRuntime(); }

export function useSessionHook(): SessionRecord | undefined {
  const rt = useUiRuntime();
  const id = useCurrentSessionId();
  const [snapshot, setSnapshot] = useState(() => rt.sessions.getSnapshot());
  useEffect(() => rt.sessions.subscribe(() => setSnapshot(rt.sessions.getSnapshot())), [rt]);
  if (!id) return undefined;
  return rt.session(id);
}

export function useSessionsHook(): readonly SessionRecord[] {
  const rt = useUiRuntime();
  return useSyncExternalStore(
    (fn) => rt.sessions.subscribe(fn),
    () => rt.sessions.getSnapshot(),
    () => rt.sessions.getSnapshot()
  );
}

export function useWorkspacesHook(): readonly WorkspaceRecord[] {
  const rt = useUiRuntime();
  return useSyncExternalStore(
    (fn) => rt.workspaces.subscribe(fn),
    () => rt.workspaces.getSnapshot(),
    () => rt.workspaces.getSnapshot()
  );
}

export function useSlotHook<K extends string>(name: K) {
  const rt = useUiRuntime();
  const entries = rt.slots.entries(name);
  const spec = rt.slots.spec(name);
  return { entries, spec };
}

const EMPTY_SLOT_ENTRIES: readonly SlotEntry[] = Object.freeze([]);

export function useSlotEntries(name: string): readonly SlotEntry[] {
  const rt = useUiRuntimeOptional();
  const core = rt?.slots as SlotCoreHandle | undefined;
  const read = useCallback(
    () => (core?.entriesOfSlot?.(name) ?? EMPTY_SLOT_ENTRIES),
    [core, name],
  );
  const [entries, setEntries] = useState<readonly SlotEntry[]>(read);
  useEffect(() => {
    if (!core) return undefined;
    setEntries(read());
     
    return core.subscribe?.(name, () => setEntries(read())) ?? undefined;
  }, [core, name, read]);
  return entries;
}

const EMPTY_COMPONENTS: readonly unknown[] = Object.freeze([]);

export function useSlotComponents(name: string): readonly unknown[] {
  const rt = useUiRuntimeOptional();
  const read = useCallback(
    () => (rt ? [...rt.slots.entries(name)] : EMPTY_COMPONENTS),
    [rt, name],
  );
  const [components, setComponents] = useState<readonly unknown[]>(read);
  useEffect(() => {
    if (!rt) return undefined;
    setComponents(read());
    return rt.slots.subscribe?.(name, () => setComponents(read())) ?? undefined;
  }, [rt, name, read]);
  return components;
}

export function renderSlotEntry(component: unknown, props?: Record<string, unknown>): ReactNode {
  if (component === null || component === undefined) return null;
  if (typeof component === "function") {
    return createElement(component as never, (props ?? {}) as never);
  }
  if (typeof component === "object" && "render" in (component as object)) {
    const render = (component as { render?: () => ReactNode }).render;
    if (typeof render === "function") return render();
  }
  return component as ReactNode;
}

export interface SlotOutletProps {
   
  name: string;
   
  props?: Record<string, unknown>;
   
  fallback?: ReactNode;
   
  first?: boolean;
   
  wrap?: (node: ReactNode, index: number) => ReactNode;
}

export function SlotOutlet({ name, props, fallback = null, first = false, wrap }: SlotOutletProps): ReactNode {
   
  const components = useSlotComponents(name);
  if (components.length === 0) return fallback;
  const list = first ? components.slice(0, 1) : components;
  return createElement(
    Fragment,
    null,
    ...list.map((component, index) => {
      const node = renderSlotEntry(component, props);
      if (wrap) return createElement(Fragment, { key: index }, wrap(node, index));
      return createElement(Fragment, { key: index }, node);
    }),
  );
}

let currentSessionId: string | null = null;
const sessionIdListeners = new Set<() => void>();
function setCurrentSessionId(id: string | null) {
  currentSessionId = id;
  for (const fn of sessionIdListeners) fn();
}
export function useCurrentSessionId(): string | undefined {
  return useSyncExternalStore(
    (fn) => { sessionIdListeners.add(fn); return () => sessionIdListeners.delete(fn); },
    () => currentSessionId ?? undefined,
    () => currentSessionId ?? undefined
  );
}

export function applyUiRuntime(ctx: { ui?: UiRuntime; slots?: SlotCoreLike; sessions?: Observable<readonly SessionRecord[]>; workspaces?: Observable<readonly WorkspaceRecord[]> } & Record<string, unknown>): () => void {
  const rt = getOrCreateSingleton();
  if (ctx && typeof ctx === "object") ctx.ui = rt;
  return () => {};
}

let runtimeCtx: UiRuntimeContext | null = null;

export function getRuntimeContext(): UiRuntimeContext {
  if (runtimeCtx) return runtimeCtx;
  const rt = getOrCreateSingleton();
  runtimeCtx = {
    slots: rt.slots,
    events: makeEvents(),
    locale: getOrCreateLocaleService(),
    theme: getOrCreateThemeService(),
    sessions: rt.sessions,
    workspaces: rt.workspaces,
    ui: rt,
  };
  return runtimeCtx;
}

export interface BuiltinUiRegistration {
   
  dispose(): void;
   
  done: Promise<void>;
}

export function registerAllBuiltinUis(): BuiltinUiRegistration {
  const rt = getOrCreateSingleton();
  const core = rt.slots as SlotCoreHandle;
  const ctx = getRuntimeContext();
  const disposers: Array<() => void> = [];
  const report: BuiltinUiPackageReport[] = [];
  let okCount = 0;
  let cancelled = false;

  const done = (async () => {
    for (const { pkg, load, ...rest } of BUILTIN_UI_APPLIES) {
      if (cancelled) return;
      const started = Date.now();

      const beforeCounts = new Map(core.snapshot().map((row) => [row.name, row.entries.length]));
      try {

        const track = serializeBuiltinUiSlotTrack({
          pkg,
          load,
          ...(rest as { description?: string; configDefaults?: Record<string, unknown> }),
        });
        if (track.disabled) {
          report.push({ pkg, ok: true, slotsRegistered: 0, slotNames: [], durationMs: 0 });
          continue;
        }
        const apply = await load();
        if (cancelled) return;
        const dispose = apply(ctx as never, undefined);
        if (typeof dispose === "function") disposers.push(() => dispose());
        okCount++;

      const touched: string[] = [];
      let slotsRegistered = 0;
      for (const row of core.snapshot()) {
        const delta = row.entries.length - (beforeCounts.get(row.name) ?? 0);
        if (delta <= 0) continue;
        slotsRegistered += delta;
        touched.push(row.name);
      }
      report.push({
        pkg,
        ok: true,
        slotsRegistered,
        slotNames: touched,
        durationMs: Math.round((Date.now() - started) * 100) / 100,
      });
    } catch (err) {
      report.push({
        pkg,
        ok: false,
        slotsRegistered: 0,
        slotNames: [],
        durationMs: Math.round((Date.now() - started) * 100) / 100,
        error: err instanceof Error ? err.message : String(err),
      });
      // eslint-disable-next-line no-console
      console.error("[ui-runtime] apply() failed for " + pkg + ":", err);
    }
  }

  lastRegisteredCount = okCount;
  lastReport = report;
   
  if (typeof window !== "undefined") {
    (window as unknown as { __ob_builtin_report?: readonly BuiltinUiPackageReport[] }).__ob_builtin_report = report;

    (window as unknown as { __ob_slotcore?: unknown }).__ob_slotcore = {
      snapshot: () => core.snapshot().map((row) => ({
        name: row.name,
        kind: row.spec.kind,
        entries: row.entries.length,
        registrants: row.entries.map((e) => e.registrant ?? null),
         
        payloadIds: row.entries.map((e) => {
          const payload = e.options.payload as { id?: unknown } | undefined;
          return payload && typeof payload.id === "string" ? payload.id : null;
        }),
      })),
      size: () => core.size(),
    };
  }
   
  const failed = report.filter((row) => !row.ok);
  if (failed.length > 0) {
    // eslint-disable-next-line no-console
    console.error(
      `[ui-runtime] ${failed.length}/${report.length} built-in UI packages failed to assemble: ` +
        failed.map((row) => `${row.pkg} (${row.error})`).join(", "),
    );
  }

  })();

  return {
    dispose() {
      cancelled = true;
      for (let i = disposers.length - 1; i >= 0; i--) {
        try { disposers[i](); } catch {   }
      }
      disposers.length = 0;
    },
    done,
  };
}

interface PluginSdkSlotDetail {
  name?: string;
  kind?: "list" | "keyed";
  scope?: "root" | "session";
  payload?: unknown;
}

interface PluginSdkCommandDetail {
  id?: string;
  label?: string;
  onExecute?: (ctx?: { args?: string }) => void;
}

export interface PluginSdkBridgeOptions {
   
  target?: Window & typeof globalThis;
}

let pluginSdkBridgeInstalled = false;
let pluginSdkBridgeDisposer: (() => void) | null = null;

export function installPluginSdkBridge(options: PluginSdkBridgeOptions = {}): () => void {
  if (pluginSdkBridgeInstalled) return pluginSdkBridgeDisposer ?? (() => {});
  const target = options.target ?? (typeof window !== "undefined" ? window : undefined);
  if (!target) return () => {};

  const core = getOrCreateSingleton().slots as SlotCoreHandle;
   
  const disposers = new Map<string, () => void>();

  const slotsChanged = (name: string): void => {

    target.dispatchEvent(new CustomEvent("ninide:slot-changed", { detail: { name } }));
  };

  const onRegisterSlot = (event: Event): void => {
    const detail = (event as CustomEvent<PluginSdkSlotDetail>).detail ?? {};
    const name = detail.name;
    if (!name) return;
    const kind = detail.kind ?? "list";
    const id = `${name}::${String((detail.payload as { id?: unknown } | undefined)?.id ?? detail.payload ?? "")}`;
     
    disposers.get(id)?.();
    const dispose = core.register(
      {
        name,
        kind: kind === "keyed" ? "keyed" : "list",
        scope: detail.scope === "session" ? "session" : "root",
        id: kind === "keyed" ? undefined : id,
        key: kind === "keyed" ? id : undefined,
        registrant: "@ninide/plugin-sdk",
        payload: detail.payload,
      },
       
      null,
    );
    disposers.set(id, () => { dispose(); disposers.delete(id); });
    slotsChanged(name);
  };

  const onUnregisterSlot = (event: Event): void => {
    const detail = (event as CustomEvent<{ name?: string }>).detail ?? {};
    const name = detail.name;
    if (!name) return;
    for (const [id, dispose] of [...disposers]) {
      if (id.startsWith(`${name}::`)) dispose();
    }
    slotsChanged(name);
  };

  const commands = new Map<string, PluginSdkCommandDetail>();
  const onRegisterCommand = (event: Event): void => {
    const detail = (event as CustomEvent<PluginSdkCommandDetail>).detail ?? {};
    if (!detail.id) return;
    commands.set(detail.id, detail);
    const dispose = core.register(
      {
        name: "plugin.command",
        kind: "list",
        scope: "root",
        id: `command::${detail.id}`,
        registrant: "@ninide/plugin-sdk",
        payload: detail,
      },
      null,
    );
    disposers.set(`command::${detail.id}`, dispose);
  };
  const onUnregisterCommand = (event: Event): void => {
    const detail = (event as CustomEvent<{ id?: string }>).detail ?? {};
    if (!detail.id) return;
    commands.delete(detail.id);
    disposers.get(`command::${detail.id}`)?.();
  };

  target.addEventListener("ninide:register-slot", onRegisterSlot as EventListener);
  target.addEventListener("ninide:unregister-slot", onUnregisterSlot as EventListener);
  target.addEventListener("ninide:register-command", onRegisterCommand as EventListener);
  target.addEventListener("ninide:unregister-command", onUnregisterCommand as EventListener);

  pluginSdkBridgeInstalled = true;
  pluginSdkBridgeDisposer = () => {
    target.removeEventListener("ninide:register-slot", onRegisterSlot as EventListener);
    target.removeEventListener("ninide:unregister-slot", onUnregisterSlot as EventListener);
    target.removeEventListener("ninide:register-command", onRegisterCommand as EventListener);
    target.removeEventListener("ninide:unregister-command", onUnregisterCommand as EventListener);
    for (const dispose of [...disposers.values()]) {
      try { dispose(); } catch {   }
    }
    disposers.clear();
    commands.clear();
    pluginSdkBridgeInstalled = false;
    pluginSdkBridgeDisposer = null;
  };
  return pluginSdkBridgeDisposer;
}

export function useSlotPayloads<T = unknown>(name: string): readonly T[] {
  const entries = useSlotEntries(name);
  return useMemo(
    () => entries
      .map((entry) => entry.options.payload as T | undefined)
      .filter((payload): payload is T => payload !== undefined),
    [entries],
  );
}
