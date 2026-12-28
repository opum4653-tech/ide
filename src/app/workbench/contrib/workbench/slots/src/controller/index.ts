/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type SlotKind = "single" | "list" | "keyed" | "chain";
export type SlotScope = "root" | "session-maybe" | "session";

export interface SlotMap {}

export type NinsorAgentExtensionUISlotKey =
  | "pi-ui-notify"
  | "pi-ui-select"
  | "pi-ui-confirm"
  | "pi-ui-set-status"
  | "pi-ui-set-working-indicator";

export interface LocaleNamespaceMap {
  common: string;
}

export interface SlotEntryDef {
  kind: SlotKind;
  scope: SlotScope;
  owner?: object;
   
  keyProps?: Record<string, object>;
   
  hookContext?: unknown;
   
  inject?: object;
}

export type SlotSpec<E extends SlotEntryDef = SlotEntryDef> = {
  kind: E["kind"];
  scope: E["scope"];
} & ("inject" extends keyof E
  ? E extends { inject: infer Injected extends object }
    ? { inject: Injected }
    : { inject?: object }
  : { inject?: never });

export type ChildrenDecl = {
  [P in string]?: SlotSpec;
};

export type OwnerOf<_K extends string = string> = object;

export type EntryKeyOf<_K extends string = string> = string;

export type KeyPropsOf<_K extends string = string, _EntryKey extends string = string> = object;

export type ScopeOf<_K extends string = string> = SlotScope;

export interface SessionStandardProps {}

export interface SessionMaybeStandardProps {}

export interface GlobalStandardProps {}

export type StandardKit<S extends SlotScope> =
  S extends "session" ? SessionStandardProps :
  S extends "session-maybe" ? SessionMaybeStandardProps :
  GlobalStandardProps;

export interface PropsRenderSlots {
   
  renderSlot(key: string, props: object): unknown;
   
  renderSlotChain?(opts: { ownerProps?: object }): unknown;
}

export interface StoreDecl<S = unknown, A = unknown> {
  init: () => S;
  persist?: string;
  actions: A;
}

export type BakedActions<_T, A extends Record<string, (...args: never[]) => void>> = {
  [K in keyof A]: A[K] extends (...params: infer P) => void
    ? (...params: P) => void
    : never;
};

export interface StoreHandle<T, A extends Record<string, (...args: never[]) => void>> {
  readonly spec: StoreDecl<T, A>;
  readonly actions: BakedActions<T, A>;
  getSnapshot(): T;
  subscribe(fn: () => void): () => void;
}

export interface PropsStore<H> {
  useStore: <S>(selector: (state: unknown) => S, eq?: (a: S, b: S) => boolean) => S;
  actions: H extends StoreHandle<unknown, infer A> ? BakedActions<unknown, A> : never;
}

export interface HooksCompartment {
  [name: string]: <S>(selector: (state: unknown) => S, eq?: (a: S, b: S) => boolean) => S;
}

export interface HostObservable<T> {
  getSnapshot(): T;
  subscribe(fn: () => void): () => void;
}

export interface SessionProvideInfo {
  sessionId: string | undefined;
  hooks: Record<string, HostObservable<unknown> | undefined>;
  props: Record<string, unknown>;
}

export interface WorkspaceProvideInfo {
  workspaceId: string | undefined;
  hooks: Record<string, HostObservable<unknown> | undefined>;
  props: Record<string, unknown>;
}

export type PropsRuntime<K extends string = string> =
  OwnerOf<K> & StandardKit<ScopeOf<K>> & {
     
    sessionId?: ScopeOf<K> extends "root" ? never : string | undefined;
     
    workspaceId?: string | undefined;
  };

export type ComposedProps<
  K extends string = string,
  EntryKey = string,
  _D extends string = string,
  H = unknown,
  I extends object = object
> =
  PropsRuntime<K>
  & PropsRenderSlots
  & (H extends StoreHandle<unknown, infer _A>
      ? PropsStore<H> & { matched?: EntryKey }
      : object)
  & I;

export interface SlotCoreLike {
  register(options: {
    name: string;
     
    kind?: SlotKind;
     
    scope?: SlotScope;
     
    key?: string;

    id?: string;
     
    order?: number;
     
    registrant?: string;

    payload?: unknown;
     
    priority?: number;
    children?: ChildrenDecl;
    store?: StoreDecl | (() => StoreHandle<unknown, Record<string, (...args: never[]) => void>>);
    inject?: (ctx: unknown) => object;
    locale?: string;
     
    select?: (owner: unknown) => unknown | null;
  }, component: unknown): () => void;
  inject(name: string, register: () => () => void): () => void;
   
  entries(name: string): readonly unknown[];

  entriesOfSlot(name: string): readonly { options?: { id?: string; registrant?: string; [k: string]: unknown }; component: unknown }[];
   
  entryForKey?(name: string, key: string): unknown | undefined;
   
  chain?(name: string): unknown | undefined;
  spec(name: string): SlotSpec | undefined;

  subscribe?(name: string, listener: () => void): () => void;
}

export interface UiRuntimeContext {
  slots: SlotCoreLike;
  events: { on(name: string, listener: (...args: unknown[]) => void): () => void };
}

export interface UiPlugin {
  name?: string;
   
  apply: (ctx: UiRuntimeContext, config?: unknown) => () => void | Promise<() => void>;
}

export type { SlotCoreLike as SlotCore };

export {};
