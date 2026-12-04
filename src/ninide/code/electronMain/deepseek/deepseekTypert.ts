/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { NinIDEService, type Context } from "@ninide/cordis";
import type { TypertHostContribution } from "@ninide/plugin-host";
import type {
  DeepSeekHostContextProvider,
  DeepSeekLookupDefinition,
  DeepSeekLookupProvider,
  DeepSeekTypertRegistryChange,
} from "./deepseekTypes";

export class DeepSeekTypertService extends NinIDEService {
  static override provide = "typert";
  readonly contexts: {
    registerClient: (key: string, binder: { identity: (context: Context) => unknown }) => () => void;
    registerHost: (key: string, provider: DeepSeekHostContextProvider) => () => void;
    configureHost: (key: string, resolver: (value: unknown) => Context | undefined | Promise<Context | undefined>) => () => void;
    getClient: (key: string) => { identity: (context: Context) => unknown } | undefined;
    getHost: (key: string) => DeepSeekHostContextProvider | undefined;
    subscribe: (listener: (change: { kind: "host-context" | "client-context"; key: string }) => void) => () => void;
  };
  readonly lookups: {
    register: (key: string, provider: DeepSeekLookupProvider) => () => void;
    configure: (key: string, resolver: (value: unknown) => unknown | Promise<unknown>) => () => void;
    get: (key: string) => DeepSeekLookupProvider | undefined;
    definitions: () => DeepSeekLookupDefinition[];
    keys: () => string[];
    subscribe: (listener: (change: { kind: "lookup"; key: string }) => void) => () => void;
  };
  readonly remotes: {
    register: (contribution: unknown) => () => unknown;
    unregister: (packageName: unknown) => unknown;
    get: (endpoint: string) => unknown;
    list: () => unknown[];
  };
  readonly local: {
    get: (endpoint: string) => unknown;
    hasSeen: (endpoint: string) => boolean;
    list: () => unknown[];
    subscribe: (listener: (change: { kind: "local"; key: string }) => void) => () => void;
  };
  readonly register: (contribution: unknown) => () => void;
  readonly get: (key: string) => { package: string; face: "host"; key: string; name: string; schema: object } | undefined;
  readonly resolve: (key: string) => { package: string; face: "host"; key: string; name: string; schema: object };
  readonly list: (filter?: { package?: string; face?: "host" }) => Array<{ package: string; face: "host"; key: string; name: string; schema: object }>;
  readonly getPackage: (packageName: string, face?: "host") => { package: string; face: "host"; key: string; model: Record<string, unknown>; invocations: unknown[] } | undefined;
  readonly listPackages: (filter?: { package?: string; face?: "host" }) => Array<{ package: string; face: "host"; key: string; model: Record<string, unknown>; invocations: unknown[] }>;
  readonly toJSONSchema: (key: string, params?: Record<string, unknown>) => Record<string, unknown>;
  readonly revision: () => number;
  readonly subscribe: (listener: (change: DeepSeekTypertRegistryChange) => void) => () => void;
  readonly beginTransaction: () => { commit: () => void; rollback: () => void };

  constructor(ctx: Context) {
    super(ctx, "typert");
    const managed = (dispose: () => void, label: string): (() => void) => {
      const effect = ctx.effect(() => dispose, label) as unknown;
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (typeof effect === "function") effect();
        else if (effect && typeof effect === "object" && "dispose" in effect && typeof effect.dispose === "function") effect.dispose();
      };
    };
    const providers = new Map<string, DeepSeekLookupProvider>();
    const lookupResolvers = new Map<string, { resolve: (value: unknown) => unknown | Promise<unknown> }>();
    const lookupDefinitions = new Map<string, DeepSeekLookupDefinition>();
    const lookupListeners = new Set<(change: { kind: "lookup"; key: string }) => void>();
    type HostRecord = TypertHostContribution & { key: string };
    const contributions = new Map<string, HostRecord>();
    const schemas = new Map<string, { package: string; face: "host"; key: string; name: string; schema: object }>();
    const localDescriptors = new Map<string, unknown>();
    const localSeen = new Set<string>();
    const localListeners = new Set<(change: { kind: "local"; key: string }) => void>();
    const contextListeners = new Set<(change: { kind: "host-context" | "client-context"; key: string }) => void>();
    const registryListeners = new Set<(change: DeepSeekTypertRegistryChange) => void>();
    let registryRevision = 0;
    let transactionDepth = 0;
    let transactionChanged = false;
    const emitRegistry = (change: Omit<DeepSeekTypertRegistryChange, "revision">): void => {
      if (transactionDepth > 0) {
        transactionChanged = true;
        return;
      }
      const next = { ...change, revision: ++registryRevision };
      for (const listener of [...registryListeners]) {
        try { listener(next); } catch { }
      }
    };
    const emitTransaction = (): void => {
      if (!transactionChanged) return;
      transactionChanged = false;
      const next = {
        kind: "transaction",
        key: "registry",
        operation: "changed",
        packages: [...contributions.values()].map((entry) => entry.package),
        revision: ++registryRevision,
      } satisfies DeepSeekTypertRegistryChange;
      for (const listener of [...registryListeners]) {
        try { listener(next); } catch { }
      }
    };
    const emitLocal = (key: string): void => {
      const change = { kind: "local" as const, key };
      for (const listener of [...localListeners]) {
        try { listener(change); } catch { }
      }
    };
    const clientContexts = new Map<string, { identity: (context: Context) => unknown }>();
    const hostContexts = new Map<string, DeepSeekHostContextProvider>();
    const hostContextResolvers = new Map<string, (value: unknown) => Context | undefined | Promise<Context | undefined>>();
    const register = <T>(table: Map<string, T>, key: string, value: T, kind: string): (() => void) => {
      if (!/^[A-Za-z0-9_.-]{1,80}$/.test(key)) throw new Error(`dsh-typert: ${kind} key is invalid: ${key}`);
      if (table.has(key)) throw new Error(`dsh-typert: ${kind} provider is already registered: ${key}`);
      table.set(key, value);
      let active = true;
      return managed(() => {
        if (!active) return;
        active = false;
        if (table.get(key) === value) table.delete(key);
      }, `dsh-typert.${kind}(${JSON.stringify(key)})`);
    };
    this.contexts = {
      registerClient: (key, binder) => {
        if (!binder || typeof binder.identity !== "function") throw new Error(`dsh-typert: client context provider is invalid: ${key}`);
        const dispose = register(clientContexts, key, binder, "client context");
        contextListeners.forEach((listener) => { try { listener({ kind: "client-context", key }); } catch { } });
        emitRegistry({ kind: "client-context", key, operation: "added" });
        return managed(() => {
          dispose();
          contextListeners.forEach((listener) => { try { listener({ kind: "client-context", key }); } catch { } });
          emitRegistry({ kind: "client-context", key, operation: "removed" });
        }, `dsh-typert.contexts.registerClient(${JSON.stringify(key)})`);
      },
      registerHost: (key, provider) => {
        if (!provider || typeof provider.resolve !== "function") throw new Error(`dsh-typert: host context provider is invalid: ${key}`);
        if (!/^[A-Za-z0-9_.-]{1,80}$/.test(key)) throw new Error(`dsh-typert: host context key is invalid: ${key}`);
        if (typeof provider.wire !== "string" || !provider.wire) throw new Error(`dsh-typert: host context wire is required: ${key}`);
        if (typeof provider.wireTypeSymbol !== "string" || !provider.wireTypeSymbol) throw new Error(`dsh-typert: host context wire type symbol is required: ${key}`);
        if (hostContexts.has(key)) throw new Error(`dsh-typert: host context provider is already registered: ${key}`);
        hostContexts.set(key, provider);
        contextListeners.forEach((listener) => { try { listener({ kind: "host-context", key }); } catch { } });
        emitRegistry({ kind: "host-context", key, operation: "added" });
        return managed(() => {
          if (hostContexts.get(key) === provider) hostContexts.delete(key);
          contextListeners.forEach((listener) => { try { listener({ kind: "host-context", key }); } catch { } });
          emitRegistry({ kind: "host-context", key, operation: "removed" });
        }, `dsh-typert.contexts.registerHost(${JSON.stringify(key)})`);
      },
      configureHost: (key, resolver) => {
        if (typeof resolver !== "function") throw new Error(`dsh-typert: host context resolver is invalid: ${key}`);
        if (!/^[A-Za-z0-9_.-]{1,80}$/.test(key)) throw new Error(`dsh-typert: host context key is invalid: ${key}`);
        if (hostContextResolvers.has(key)) throw new Error(`dsh-typert: host context resolver is already configured: ${key}`);
        hostContextResolvers.set(key, resolver);
        contextListeners.forEach((listener) => { try { listener({ kind: "host-context", key }); } catch { } });
        emitRegistry({ kind: "host-context", key, operation: "added" });
        return managed(() => {
          if (hostContextResolvers.get(key) === resolver) hostContextResolvers.delete(key);
          contextListeners.forEach((listener) => { try { listener({ kind: "host-context", key }); } catch { } });
          emitRegistry({ kind: "host-context", key, operation: "removed" });
        }, `dsh-typert.contexts.configureHost(${JSON.stringify(key)})`);
      },
      getClient: (key) => clientContexts.get(key),
      getHost: (key) => {
        const provider = hostContexts.get(key);
        const resolver = hostContextResolvers.get(key);
        if (!provider) return undefined;
        if (!resolver) return provider;
        return { wire: provider.wire, wireTypeSymbol: provider.wireTypeSymbol, resolve: resolver };
      },
      subscribe: (listener) => {
        contextListeners.add(listener);
        return managed(() => contextListeners.delete(listener), "dsh-typert.contexts.subscribe");
      },
    };
    this.lookups = {
      register: (key, provider) => {
        if (!/^[A-Za-z0-9_.-]{1,80}$/.test(key)) throw new Error(`dsh-typert: lookup key is invalid: ${key}`);
        if (!provider || typeof provider.resolve !== "function") throw new Error(`dsh-typert: lookup provider is invalid: ${key}`);
        if (typeof provider.parameter !== "string" || !provider.parameter) throw new Error(`dsh-typert: lookup parameter is required: ${key}`);
        if (typeof provider.wire !== "string" || !provider.wire) throw new Error(`dsh-typert: lookup wire is required: ${key}`);
        if (typeof provider.hostTypeSymbol !== "string" || !provider.hostTypeSymbol) throw new Error(`dsh-typert: lookup host type symbol is required: ${key}`);
        if (typeof provider.wireTypeSymbol !== "string" || !provider.wireTypeSymbol) throw new Error(`dsh-typert: lookup wire type symbol is required: ${key}`);
        if (providers.has(key)) throw new Error(`dsh-typert: lookup provider is already registered: ${key}`);
        const definition: DeepSeekLookupDefinition = {
          key,
          parameter: provider.parameter,
          wire: provider.wire,
          hostTypeSymbol: provider.hostTypeSymbol,
          wireTypeSymbol: provider.wireTypeSymbol,
        };
        const known = lookupDefinitions.get(key);
        if (known && (known.parameter !== definition.parameter
          || known.wire !== definition.wire
          || known.hostTypeSymbol !== definition.hostTypeSymbol
          || known.wireTypeSymbol !== definition.wireTypeSymbol)) {
          throw new Error(`dsh-typert: lookup ${JSON.stringify(key)} changed its wire declaration during this registry lifetime`);
        }
        lookupDefinitions.set(key, definition);
        providers.set(key, provider);
        lookupListeners.forEach((listener) => { try { listener({ kind: "lookup", key }); } catch { } });
        emitRegistry({ kind: "lookup", key, operation: "added" });
        let active = true;
        return managed(() => {
          if (!active) return;
          active = false;
          if (providers.get(key) === provider) providers.delete(key);
          lookupListeners.forEach((listener) => { try { listener({ kind: "lookup", key }); } catch { } });
          emitRegistry({ kind: "lookup", key, operation: "removed" });
        }, `dsh-typert.lookups.register(${JSON.stringify(key)})`);
      },
      configure: (key, resolver) => {
        if (!/^[A-Za-z0-9_.-]{1,80}$/.test(key)) throw new Error(`dsh-typert: lookup key is invalid: ${key}`);
        if (typeof resolver !== "function") throw new Error(`dsh-typert: lookup resolver is invalid: ${key}`);
        if (lookupResolvers.has(key)) throw new Error(`dsh-typert: lookup resolver is already configured: ${key}`);
        const configured = { resolve: resolver };
        lookupResolvers.set(key, configured);
        lookupListeners.forEach((listener) => { try { listener({ kind: "lookup", key }); } catch { } });
        emitRegistry({ kind: "lookup", key, operation: "added" });
        return managed(() => {
          if (lookupResolvers.get(key) === configured) lookupResolvers.delete(key);
          lookupListeners.forEach((listener) => { try { listener({ kind: "lookup", key }); } catch { } });
          emitRegistry({ kind: "lookup", key, operation: "removed" });
        }, `dsh-typert.lookups.configure(${JSON.stringify(key)})`);
      },
      get: (key) => {
        const provider = providers.get(key);
        const resolver = lookupResolvers.get(key);
        if (!provider && !resolver) return undefined;
        if (!resolver && provider) return provider;
        if (!provider) return undefined;
        return { ...provider, resolve: resolver!.resolve };
      },
      definitions: () => [...lookupDefinitions.values()],
      keys: () => [...providers.keys()],
      subscribe: (listener) => {
        lookupListeners.add(listener);
        return managed(() => lookupListeners.delete(listener), "dsh-typert.lookups.subscribe");
      },
    };
    const remote = ctx.get("dshRemote") as {
      register: (contribution: unknown) => () => unknown;
      unregister: (packageName: unknown) => unknown;
      list: () => string[];
      get?: (endpoint: string) => unknown;
      descriptors?: () => unknown[];
    } | undefined;
    const fallback: NonNullable<typeof remote> = {
      register: () => () => undefined,
      unregister: () => ({ package: "", removed: false }),
      list: () => [] as string[],
    };
    const active = remote ?? fallback;
    this.remotes = {
      register: (contribution) => active.register(contribution),
      unregister: (packageName) => active.unregister(packageName),
      get: (endpoint) => active.get?.(endpoint) ?? active.descriptors?.().find((entry) => {
        if (!entry || typeof entry !== "object") return false;
        const item = entry as { namespace?: unknown; method?: unknown };
        return `${String(item.namespace)}/${String(item.method)}` === endpoint;
      }),
      list: () => active.descriptors?.() ?? active.list() as unknown[],
    };
    const validateContribution = (value: unknown): TypertHostContribution => {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("dsh-typert: contribution must be an object");
      const contribution = value as TypertHostContribution;
      if (typeof contribution.package !== "string" || !contribution.package) throw new Error("dsh-typert: contribution.package is required");
      if (contribution.face !== "host") throw new Error(`dsh-typert: ${contribution.package} contribution.face must be host`);
      if (!Array.isArray(contribution.schemas) || !Array.isArray(contribution.invocations)
        || !contribution.model || typeof contribution.model !== "object") {
        throw new Error(`dsh-typert: ${contribution.package} contribution is invalid`);
      }
      for (const [index, schema] of contribution.schemas.entries()) {
        if (!schema || typeof schema !== "object" || typeof schema.name !== "string" || !schema.name
          || !schema.schema || typeof schema.schema !== "object") {
          throw new Error(`dsh-typert: ${contribution.package} schema[${index}] is invalid`);
        }
        if (schemas.has(`${contribution.package}#${schema.name}`)) throw new Error(`dsh-typert: schema is already registered: ${contribution.package}#${schema.name}`);
      }
      return contribution;
    };
    this.register = (value) => {
      const contribution = validateContribution(value);
      const key = `${contribution.package}#host`;
      if (contributions.has(key)) throw new Error(`dsh-typert: package is already registered: ${contribution.package}`);
      const schemaKeys = new Set<string>();
      const invocationEndpoints = new Set<string>();
      for (const item of contribution.schemas) {
        const schemaKey = `${contribution.package}#${item.name}`;
        if (schemaKeys.has(schemaKey) || schemas.has(schemaKey)) throw new Error(`dsh-typert: schema is already registered: ${schemaKey}`);
        schemaKeys.add(schemaKey);
      }
      for (const invocation of contribution.invocations) {
        if (!invocation || typeof invocation !== "object") throw new Error(`dsh-typert: ${contribution.package} invocation is invalid`);
        const item = invocation as { namespace?: unknown; method?: unknown; id?: unknown };
        if (typeof item.namespace !== "string" || typeof item.method !== "string" || typeof item.id !== "string") {
          throw new Error(`dsh-typert: ${contribution.package} invocation is invalid`);
        }
        const endpoint = `${item.namespace}/${item.method}`;
        if (invocationEndpoints.has(endpoint) || localDescriptors.has(endpoint)) throw new Error(`dsh-typert: local endpoint is already registered: ${endpoint}`);
        invocationEndpoints.add(endpoint);
      }
      const record: HostRecord = { ...contribution, key };
      contributions.set(key, record);
      for (const item of contribution.schemas) {
        const schemaKey = `${contribution.package}#${item.name}`;
        schemas.set(schemaKey, { package: contribution.package, face: "host", key: schemaKey, name: item.name, schema: item.schema });
      }
      for (const invocation of contribution.invocations) {
        const item = invocation as { namespace: string; method: string };
        const endpoint = `${item.namespace}/${item.method}`;
        localDescriptors.set(endpoint, invocation);
        localSeen.add(endpoint);
        emitLocal(endpoint);
      }
      emitRegistry({
        kind: "package",
        key,
        operation: "added",
        package: contribution.package,
        face: "host",
        endpoints: contribution.invocations.map((item) => `${(item as { namespace: string }).namespace}/${(item as { method: string }).method}`),
        schemas: contribution.schemas.map((item) => `${contribution.package}#${item.name}`),
      });
      let active = true;
      return managed(() => {
        if (!active) return;
        active = false;
        if (contributions.get(key) !== record) return;
        contributions.delete(key);
        for (const item of contribution.schemas) schemas.delete(`${contribution.package}#${item.name}`);
        for (const invocation of contribution.invocations) {
          const item = invocation as { namespace: string; method: string };
          const endpoint = `${item.namespace}/${item.method}`;
          if (localDescriptors.get(endpoint) === invocation) {
            localDescriptors.delete(endpoint);
            emitLocal(endpoint);
          }
        }
        emitRegistry({
          kind: "package",
          key,
          operation: "removed",
          package: contribution.package,
          face: "host",
          endpoints: contribution.invocations.map((item) => `${(item as { namespace: string }).namespace}/${(item as { method: string }).method}`),
          schemas: contribution.schemas.map((item) => `${contribution.package}#${item.name}`),
        });
      }, `dsh-typert.register(${JSON.stringify(contribution.package)})`);
    };
    this.local = {
      get: (endpoint) => localDescriptors.get(endpoint),
      hasSeen: (endpoint) => localSeen.has(endpoint),
      list: () => [...localDescriptors.values()],
      subscribe: (listener) => {
        localListeners.add(listener);
        return () => localListeners.delete(listener);
      },
    };
    this.get = (key) => schemas.get(key);
    this.resolve = (key) => {
      const schema = schemas.get(key);
      if (!schema) throw new Error(`dsh-typert: schema is not registered: ${key}`);
      return schema;
    };
    this.list = (filter = {}) => [...schemas.values()]
      .filter((schema) => filter.package === undefined || schema.package === filter.package)
      .map((schema) => ({ ...schema }));
    this.getPackage = (packageName) => {
      const contribution = contributions.get(`${packageName}#host`);
      return contribution ? { package: contribution.package, face: "host" as const, key: contribution.key, model: contribution.model, invocations: [...contribution.invocations] } : undefined;
    };
    this.listPackages = (filter = {}) => [...contributions.values()]
      .filter((contribution) => filter.package === undefined || contribution.package === filter.package)
      .map((contribution) => ({ package: contribution.package, face: "host" as const, key: contribution.key, model: contribution.model, invocations: contribution.invocations }));
    this.toJSONSchema = (key, params = {}) => {
      const schema = schemas.get(key)?.schema as { toJSONSchema?: (options?: Record<string, unknown>) => unknown; _zod?: { toJSONSchema?: (options?: Record<string, unknown>) => unknown } } | undefined;
      if (!schema) throw new Error(`dsh-typert: schema is not registered: ${key}`);
      if (typeof schema.toJSONSchema === "function") return schema.toJSONSchema(params) as Record<string, unknown>;
      if (typeof schema._zod?.toJSONSchema === "function") return schema._zod.toJSONSchema(params) as Record<string, unknown>;
      throw new Error(`dsh-typert: schema cannot be projected to JSON Schema: ${key}`);
    };
    this.revision = () => registryRevision;
    this.subscribe = (listener) => {
      registryListeners.add(listener);
      return () => registryListeners.delete(listener);
    };
    this.beginTransaction = () => {
      transactionDepth += 1;
      let active = true;
      const finish = (commit: boolean): void => {
        if (!active) return;
        active = false;
        transactionDepth = Math.max(0, transactionDepth - 1);
        if (!commit && transactionDepth === 0) transactionChanged = false;
        if (transactionDepth === 0 && commit) emitTransaction();
      };
      return { commit: () => finish(true), rollback: () => finish(false) };
    };
  }
}
