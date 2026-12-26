/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import * as React from "react";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as ReactDom from "react-dom";
import * as ReactDomClient from "react-dom/client";
import { Context } from "@app/cordis";
import { invoke as invokeElectron, listenRpc } from "@app/platform/electronApi";
import { useSessionsStore } from "@/stores/sessionsStore";
import {
  createAppRendererProfile,
  appRendererPluginIndex,
} from "@app/bundleBase/renderer";
import {
  composePluginPatches,
  parseCordisPatch,
  patchRowsToApp,
} from "@app/pluginHost/rendererPatch";
import {
  RendererEventRegistry,
  RendererContributionRegistry,
  RendererPluginLoader,
  ClientModuleSystem,
  type ClientModuleRegistrationTarget,
  type RendererContribution,
  type RendererPlugin,
  type RendererPluginEntry,
  type RendererPluginStatus,
  createRendererContext,
  createDeepSeekClientCompatibilityModules,
  createWebHarnessTransport,
  type ClientRemoteContribution,
  type RendererPluginProfile,
  type RendererAgentApi,
  type RendererAgentEvent,
  type HarnessTransportEvent,
  type HarnessTransport,
} from "@app/rendererHost";
import * as AppCordis from "@app/cordis";
import {
  agentListPlugins,
  agentPluginInventory,
  agentPluginEvents,
  agentPluginReadiness,
  agentPluginSnapshot,
  agentToolsList,
  agentListRendererPluginEntries,
  agentRendererPluginBootGraph,
  agentResolveRendererPluginModule,
  agentReportTransactionReceipt,
  agentOnEvent,
  agentOnPluginEvent,
  agentSessionEventLog,
  agentCurrentModel,
  agentListCommands,
  ninsorAgentInit,
  ninsorAgentNewSession,
  ninsorAgentLoadSession,
  ninsorAgentListSessions,
  ninsorAgentListWorkspaces,
  ninsorAgentSend,
  ninsorAgentSteer,
  ninsorAgentFollowUp,
  ninsorAgentCancel,
  ninsorAgentSetModel,
  ninsorAgentSessionInfo,
  ninsorAgentSessionUsage,
  type AppPluginEvent,
  type AppPluginInventory,
  type AppPluginStatus,
  type AppRemoteContribution,
} from "@app/contract/ninsorAgentClient";
import type { PluginReadinessSnapshot } from "@app/pluginHost";

function isTrustedModuleUrl(raw: string): boolean {
  if (!raw || typeof raw !== "string") return false;
  let url: URL;
  try {
    url = typeof window !== "undefined"
      ? new URL(raw, window.location.href)
      : new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol === "file:") return true;
  if (url.protocol === "http:" || url.protocol === "https:") {

    if (typeof window === "undefined") return false;
    return url.origin === window.location.origin;
  }
  return false;
}

function assertTrustedModuleUrl(raw: string, context: string): void {
  if (!isTrustedModuleUrl(raw)) {
    throw new Error(`renderer-plugin: rejected untrusted module URL (${context})`);
  }
}

interface RendererPluginRuntime {
  context: Context;
  loader: RendererPluginLoader;
  events: RendererEventRegistry;
  contributions: RendererContributionRegistry;
   
  transport: HarnessTransport;
   
  loadBuiltinProfile(): Promise<void>;
   
  loadDiscoveredProfile(): Promise<void>;
   
  reloadDiscoveredProfile(): Promise<void>;
	 
	replayMainEvents(): Promise<number>;
	 
	getPendingRendererTransactionId(): string | null;
	 
	reportRendererReceipt(surface: string, details?: Record<string, unknown>): Promise<boolean>;
	 
	dispose(): void;

	registerUserProfile(profile: RendererPluginProfile): void;

	loadCordisPatch(source: string, scope?: Record<string, unknown>): Promise<void>;
}

let pendingRendererTransactionId: string | null = null;

function captureRendererReceiptTransaction(transactionId: string | null | undefined): void {
	if (typeof transactionId === "string" && transactionId.trim()) {
		pendingRendererTransactionId = transactionId;
	}
}

let singleton: RendererPluginRuntime | null = null;

function recordRendererDiagnostic(type: string, payload: unknown): void {
	const scope = globalThis as typeof globalThis & {
		__APP_RENDERER_DIAGNOSTICS__?: Array<{ type: string; payload: unknown }>;
	};
	const diagnostics = scope.__APP_RENDERER_DIAGNOSTICS__ ?? [];
	diagnostics.push({ type, payload });
	if (diagnostics.length > 50) diagnostics.splice(0, diagnostics.length - 50);
	scope.__APP_RENDERER_DIAGNOSTICS__ = diagnostics;
	if (/failed|error/i.test(type) && typeof window !== "undefined") {
		const api = (window as Window & { api?: { apiVersion?: number; invoke?: (c: string, args?: unknown) => Promise<unknown> } }).api;
		if (api?.apiVersion === 1 && typeof api.invoke === "function") {
			void api.invoke("diagnostics:record", {
				entries: [{ level: "warn", category: "renderer", message: `pluginRuntime:${type}`, meta: { payload } }],
			}).catch(() => undefined);
		}
	}
}

function entriesEqual(left: RendererPluginEntry, right: RendererPluginEntry): boolean {
	if (left.id !== right.id) return false;
	if (left.name !== right.name) return false;
	if (left.moduleId !== right.moduleId) return false;
	if (left.immediately !== right.immediately) return false;
	if (Boolean(left.disabled) !== Boolean(right.disabled)) return false;
	if (JSON.stringify(left.inject ?? null) !== JSON.stringify(right.inject ?? null)) return false;
	if (JSON.stringify(left.external ?? null) !== JSON.stringify(right.external ?? null)) return false;
	if (JSON.stringify(left.children ?? null) !== JSON.stringify(right.children ?? null)) return false;
	if (JSON.stringify(left.config ?? null) !== JSON.stringify(right.config ?? null)) return false;
	return true;
}

function materializeRendererProfile(profile: RendererPluginProfile): RendererPluginEntry[] {
  if (!profile.patches?.length) return profile.entries.map((entry) => ({ ...entry }));
  const composed = composePluginPatches(profile.entries, profile.patches as never[][]);
  return composed.map((entry) => ({
    id: entry.id,
    moduleId: entry.moduleId,
    name: entry.name,
    config: entry.config,
    inject: entry.inject,
    external: entry.external,
    immediately: entry.immediately,
    disabled: entry.disabled,
    group: entry.group,
    children: entry.children as RendererPluginEntry["children"] | undefined,
  }));
}

function rendererHarnessClientIdentity(): string | undefined {
  const storageKey = "app.harness.client-identity";
  try {
    const storage = globalThis.localStorage;
    const existing = storage?.getItem(storageKey)?.trim();
    if (existing && /^[A-Za-z0-9._:-]{1,128}$/.test(existing)) return existing;
    const generated = globalThis.crypto?.randomUUID?.() ?? "renderer-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(generated)) return undefined;
    storage?.setItem(storageKey, generated);
    return generated;
  } catch {
    return undefined;
  }
}

function buildRuntime(): RendererPluginRuntime {
  const transport = createWebHarnessTransport({
    baseUrl: async () => {
      const address = await invokeElectron<{ baseUrl?: string }>("harness:address");
      return address?.baseUrl;
    },
    authToken: async () => {
      const address = await invokeElectron<{ token?: string }>("harness:address");
      return address?.token;
    },
    clientIdentity: rendererHarnessClientIdentity,
    loadPersistedCursors: () => invokeElectron<Record<string, number>>("harness:session-cursors"),
    persistCursors: (cursor) => invokeElectron("harness:session-cursors-set", cursor),
    loadResumeToken: () => invokeElectron<string | undefined>("harness:resume-token"),
    persistResumeToken: (token) => invokeElectron("harness:resume-token-set", token),
    persistDebounceMs: 2500,
  });
  const agentApi: RendererAgentApi = {
    apiVersion: 1,
    transport,
    init: (cwd) => ninsorAgentInit(cwd),
    newSession: (cwd, modelId) => ninsorAgentNewSession(cwd, modelId),
    loadSession: (sessionId, cwd) => ninsorAgentLoadSession(sessionId, cwd),
    listSessions: (cwd) => ninsorAgentListSessions(cwd),
    listWorkspaces: () => ninsorAgentListWorkspaces(),
    prompt: (sessionId, text) => ninsorAgentSend(sessionId, text),
    steer: (sessionId, text) => ninsorAgentSteer(sessionId, text),
    followUp: (sessionId, text) => ninsorAgentFollowUp(sessionId, text),
    abort: (sessionId) => ninsorAgentCancel(sessionId),
    setModel: (sessionId, modelId) => ninsorAgentSetModel(sessionId, modelId),
    currentModel: () => agentCurrentModel(),
    sessionInfo: (sessionId) => ninsorAgentSessionInfo(sessionId),
    sessionUsage: (sessionId) => ninsorAgentSessionUsage(sessionId),
    eventLog: (query) => agentSessionEventLog(query),
    listCommands: () => agentListCommands(),
    listPlugins: () => agentListPlugins(),
    toolsList: () => agentToolsList(),
    onEvent: (handler) => agentOnEvent((event) => handler(event as RendererAgentEvent)),
    onPluginEvent: (handler) => agentOnPluginEvent((event) => handler(event as RendererAgentEvent)),
    onRpcMessage: async (handler) => listenRpc(handler),
    invoke: (channel, args) => invokeElectron(channel, args),
  };
  const context = createRendererContext(new Context(), agentApi);
  let clientModules: ClientModuleSystem | null = null;
  let clientModuleTarget: ClientModuleRegistrationTarget | null = null;
  let previousModuleLoader: unknown;
  let previousBootGraph: unknown;
  let installedModuleLoader: ClientModuleRegistrationTarget | null = null;
  let installedBootGraph: unknown;
  let moduleGeneration = 0;
  const loader = new RendererPluginLoader(context, async (specifier) => {
    const builtin = appRendererPluginIndex.get(specifier);
    if (builtin) return builtin;
    if (specifier.startsWith("app:renderer/")) {
      if (clientModules) return clientModules.import(specifier);
      const moduleKey = specifier.slice("app:renderer/".length);
      const moduleUrl = await agentResolveRendererPluginModule(moduleKey);
      assertTrustedModuleUrl(moduleUrl, `resolved module ${moduleKey}`);
      return import(/* @vite-ignore */ moduleUrl);
    }

    assertTrustedModuleUrl(specifier, `raw specifier ${specifier}`);
    return import(/* @vite-ignore */ specifier);
  });
  const events = context.get("rendererEvents") as RendererEventRegistry;
  const contributions = context.get("rendererContributions") as RendererContributionRegistry;
	let builtinProfilePromise: Promise<void> | null = null;
	let discoveredProfilePromise: Promise<void> | null = null;
	let discoveredEntries: RendererPluginEntry[] = [];
	let discoveredReloadPromise: Promise<void> | null = null;
	let discoveredReloadRequested = false;

	async function reportRendererReloadReceipt(
		surface: string,
		details: Record<string, unknown>,
	): Promise<void> {
		const transactionId = pendingRendererTransactionId;
		pendingRendererTransactionId = null;
		if (!transactionId) return;
		try {
			await agentReportTransactionReceipt(transactionId, surface, details);
		} catch (error) {
			recordRendererDiagnostic("renderer-receipt-error", { transactionId, surface, error: String(error) });
		}
	}
	let discoveredRemoteDisposers: Array<() => Promise<void>> = [];
	let discoveredRemoteContributions: AppRemoteContribution[] = [];

	let userProfiles: RendererPluginProfile[] = [];
  const readDiscoveredEntries = async (): Promise<RendererPluginEntry[]> => {
    const entries = await agentListRendererPluginEntries();
    return entries.map((entry) => ({
      id: entry.id,
      moduleId: entry.moduleId,
      name: entry.moduleKey ? `app:renderer/${entry.moduleKey}` : (entry.moduleUrl ?? entry.name),
      inject: entry.inject,
      external: entry.external,
      immediately: entry.immediately,
      config: entry.config,
      disabled: entry.disabled,
    }));
  };
  const createClientModules = async (entries: readonly RendererPluginEntry[]): Promise<void> => {

    const userEntries = userProfiles.flatMap((profile) => profile.entries ?? []);
    const combined = [...entries, ...userEntries.filter((user) => !entries.some((entry) => entry.id === user.id))];
    const registrationTarget: ClientModuleRegistrationTarget = {
      mode: "queue" as const,
      pendingQueue: [],
      load(registration) {
        this.pendingQueue.push(registration);
      },
    };
    const globalScope = globalThis as typeof globalThis & {
      __ModuleLoader__?: typeof registrationTarget;
      __DSH_BOOT__?: unknown;
    };
    if (!clientModuleTarget) previousModuleLoader = globalScope.__ModuleLoader__;
    if (!clientModules) previousBootGraph = globalScope.__DSH_BOOT__;
    globalScope.__ModuleLoader__ = registrationTarget;
    installedModuleLoader = registrationTarget;
    clientModuleTarget = registrationTarget;
    moduleGeneration += 1;
    let hostGraph: Awaited<ReturnType<typeof agentRendererPluginBootGraph>> | undefined;
    try {
      if (typeof agentRendererPluginBootGraph === "function") hostGraph = await agentRendererPluginBootGraph();
    } catch {
       
    }
    const hostUrls = new Map((hostGraph?.entries ?? []).map((entry) => [entry.id, entry.url]));
    const cacheBustedUrl = (raw: string): string => {
      const url = new URL(raw);
      if (/^(?:file:|https?:)$/i.test(url.protocol)) {
        url.searchParams.set("app_reload", String(moduleGeneration));
      }
      return url.href;
    };
    clientModules = new ClientModuleSystem({
      entries: combined.map((entry) => ({
        id: entry.id,
        moduleId: entry.moduleId,
        moduleKey: entry.id,
        name: entry.moduleId?.startsWith("@deepseek-ai/") ? entry.moduleId : entry.name,
        inject: Array.isArray(entry.inject) ? entry.inject : undefined,
        external: entry.external,
        immediately: entry.immediately,
      })),
      resolveModuleUrl: async (entry) => {
        const raw = hostUrls.get(entry.id) ?? await agentResolveRendererPluginModule(entry.moduleKey ?? entry.id);
        return cacheBustedUrl(raw);
      },
      loadBundle: async (_entry, url) => {
        if (/^file:/i.test(url)) return;
        if (typeof document === "undefined") return;
        assertTrustedModuleUrl(url, `bundle ${_entry?.id ?? ""}`);
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.async = true;
          script.src = url;
          script.onload = () => { script.remove(); resolve(); };
          script.onerror = () => { script.remove(); reject(new Error(`renderer-module: bundle failed to load ${url}`)); };
          document.head.append(script);
        });
      },
      importModule: async (_entry, url) => {
        assertTrustedModuleUrl(url, `importModule ${_entry?.id ?? ""}`);
        return import(/* @vite-ignore */ url);
      },
      staticModules: {
        react: React,
        "react/jsx-runtime": ReactJsxRuntime,
        "react-dom": ReactDom,
        "react-dom/client": ReactDomClient,
        "@app/cordis": AppCordis,
        "@cordisjs/core": AppCordis,
        "@deepseek-ai/cordis": AppCordis,
        ...createDeepSeekClientCompatibilityModules(React),
      },
      registrationTarget,
    });
    const graph = await clientModules.bootGraph();
    const bootGraph = hostGraph
      ? { ...hostGraph, entries: hostGraph.entries.map((entry) => ({ ...entry, url: cacheBustedUrl(entry.url) })) }
      : graph;
    (globalThis as typeof globalThis & { __DSH_BOOT__?: unknown }).__DSH_BOOT__ = bootGraph;
    installedBootGraph = bootGraph;
    await Promise.all(combined.filter((entry) => entry.immediately).map((entry) => clientModules!.prefetch(entry.id)));
  };
  const mountDiscoveredRemotes = async (): Promise<void> => {
    const remote = context.get("remote") as {
      $mountLocal?: (contribution: ClientRemoteContribution) => () => Promise<void>;
    } | undefined;
    if (!remote?.$mountLocal) return;
    const ninsorAgentClient = await import("@app/contract/ninsorAgentClient");
    let listRemoteContributions: (() => Promise<AppRemoteContribution[]>) | undefined;
    try {
      listRemoteContributions = (ninsorAgentClient as typeof ninsorAgentClient & {
        agentListRemoteContributions?: () => Promise<AppRemoteContribution[]>;
      }).agentListRemoteContributions;
    } catch {
      return;
    }
    if (typeof listRemoteContributions !== "function") return;
    const next = await listRemoteContributions();
    const previous = discoveredRemoteContributions;
    const disposeAll = async (disposers: Array<() => Promise<void>>): Promise<void> => {
      const errors: unknown[] = [];
      for (const dispose of disposers.slice().reverse()) {
        try { await dispose(); } catch (error) { errors.push(error); }
      }
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1) throw new AggregateError(errors, "renderer-plugin: remote disposal failed");
    };
    const previousDisposers = discoveredRemoteDisposers;
    discoveredRemoteDisposers = [];
    discoveredRemoteContributions = [];
    try {
      await disposeAll(previousDisposers);
    } catch (error) {

      discoveredRemoteDisposers = previousDisposers;
      discoveredRemoteContributions = previous;
      throw error;
    }
    const existing = new Set((context.get("typert") as { remotes?: { list?: () => Array<{ package?: string }> } } | undefined)?.remotes?.list?.().map((entry) => entry.package).filter((value): value is string => Boolean(value)) ?? []);
    const mounted: Array<() => Promise<void>> = [];
    try {
      for (const contribution of next) {
        if (existing.has(contribution.package)) continue;
        mounted.push(remote.$mountLocal(contribution as unknown as ClientRemoteContribution));
      }
    } catch (error) {
      const cleanupErrors: unknown[] = [];
      try { await disposeAll(mounted); } catch (cleanupError) { cleanupErrors.push(cleanupError); }
      const restored: Array<() => Promise<void>> = [];
      try {
        for (const contribution of previous) {
          if (!existing.has(contribution.package)) restored.push(remote.$mountLocal(contribution as unknown as ClientRemoteContribution));
        }
      } catch (restoreError) {
        cleanupErrors.push(restoreError);
        try { await disposeAll(restored); } catch (cleanupError) { cleanupErrors.push(cleanupError); }
        discoveredRemoteDisposers = [];
        discoveredRemoteContributions = [];
        throw new AggregateError([error, ...cleanupErrors], "renderer-plugin: remote mount rollback failed");
      }
      discoveredRemoteDisposers = restored;
      discoveredRemoteContributions = previous;
      if (cleanupErrors.length) throw new AggregateError([error, ...cleanupErrors], "renderer-plugin: remote mount cleanup failed");
      throw error;
    }
    discoveredRemoteDisposers = mounted;
    discoveredRemoteContributions = next;
  };

  const applyUserProfiles = async (): Promise<void> => {
    for (const profile of userProfiles) {
      try {
        const missing: RendererPluginEntry[] = [];
        for (const entry of materializeRendererProfile(profile)) {
          let current: string | undefined;
          try {
            current = loader.resolve(entry.id).status.state;
          } catch {
             
          }
          if (current === "loaded" || current === "pending" || current === "disabled") continue;
          if (current === "failed") {

            try { await loader.remove(entry.id); } catch {   }
          }
          missing.push(entry);
        }
        if (missing.length) await loader.load(missing);
      } catch (error) {
        events.emit("renderer/profile-reload-failed", { error: String(error), source: "user-profile" });
      }
    }
  };
  return {
    context,
    loader,
    events,
    contributions,
    transport,
    loadBuiltinProfile() {
      if (!builtinProfilePromise) {
        const profile = createAppRendererProfile();
        builtinProfilePromise = loader.loadProfile(profile).then(() => undefined);
      }
      return builtinProfilePromise;
    },
	async loadDiscoveredProfile() {
		if (!discoveredProfilePromise) {
			discoveredProfilePromise = (async () => {
					discoveredEntries = await readDiscoveredEntries();
					await createClientModules(discoveredEntries);
					await loader.load(discoveredEntries);
					await mountDiscoveredRemotes();
				await applyUserProfiles();
			})();
		}
		await discoveredProfilePromise;
	},
	async reloadDiscoveredProfile() {
		if (discoveredReloadPromise) {
			discoveredReloadRequested = true;
			recordRendererDiagnostic("profile-reload-coalesced", {});
			return discoveredReloadPromise;
		}
		recordRendererDiagnostic("profile-reload-start", { previous: discoveredEntries.map((entry) => entry.id) });
		discoveredReloadPromise = (async () => {
				do {
				discoveredReloadRequested = false;
				await Promise.all([builtinProfilePromise, discoveredProfilePromise]);
				const startedAt = Date.now();
				const next = await readDiscoveredEntries();
				const previous = {
					clientModules,
					clientModuleTarget,
					installedModuleLoader,
					installedBootGraph,
					moduleGeneration,
					globalModuleLoader: (globalThis as typeof globalThis & { __ModuleLoader__?: unknown }).__ModuleLoader__,
					globalBootGraph: (globalThis as typeof globalThis & { __DSH_BOOT__?: unknown }).__DSH_BOOT__,
					entries: [...discoveredEntries],
				};
				let candidateModules: ClientModuleSystem | null = null;
				try {
					await createClientModules(next);
					candidateModules = clientModules !== previous.clientModules ? clientModules : null;
					for (const entry of [...discoveredEntries].reverse()) {
						if (loader.resolve(entry.id).status.state !== "unloaded") await loader.remove(entry.id);
					}
					await loader.load([...next]);
					await mountDiscoveredRemotes();
					await applyUserProfiles();
					discoveredEntries = next;
					recordRendererDiagnostic("profile-reload-complete", { next: next.map((entry) => entry.id), loader: loader.list().map((entry) => ({ id: entry.id, state: entry.state })) });
					previous.clientModules?.dispose();
				} catch (error) {
					recordRendererDiagnostic("profile-reload-error", { next: next.map((entry) => entry.id), error: String(error) });
					const failedCandidate = clientModules !== previous.clientModules ? clientModules : candidateModules;
					failedCandidate?.dispose();
					const globalScope = globalThis as typeof globalThis & { __ModuleLoader__?: unknown; __DSH_BOOT__?: unknown };
					clientModules = previous.clientModules;
					clientModuleTarget = previous.clientModuleTarget;
					installedModuleLoader = previous.installedModuleLoader;
					installedBootGraph = previous.installedBootGraph;
					moduleGeneration = previous.moduleGeneration;
					globalScope.__ModuleLoader__ = previous.globalModuleLoader;
					globalScope.__DSH_BOOT__ = previous.globalBootGraph;
					discoveredEntries = previous.entries;
					try {
						const rollbackIds = new Set([...previous.entries, ...next].map((entry) => entry.id));
						const stale = loader.list().filter((entry) => rollbackIds.has(entry.id));
						for (const entry of stale.reverse()) await loader.remove(entry.id);
						if (previous.entries.length) await loader.load(previous.entries);
						await applyUserProfiles();
						await reportRendererReloadReceipt("renderer", {
							rolledBack: true,
							entries: previous.entries.length,
							elapsedMs: Date.now() - startedAt,
						});
					} catch (rollbackError) {
						await reportRendererReloadReceipt("renderer", {
							rolledBack: false,
							rollbackError: String(rollbackError),
							elapsedMs: Date.now() - startedAt,
						});
						throw new AggregateError([error, rollbackError], "renderer-plugin: profile reload rollback failed");
					}
					throw error;
				}
			} while (discoveredReloadRequested);
		})().finally(() => {
			discoveredReloadPromise = null;
			discoveredReloadRequested = false;
		});
		return discoveredReloadPromise;
	},
    async replayMainEvents() {
      const history = (await agentPluginEvents()) as AppPluginEvent[];
      const fallbackHistory = history.length > 0 ? history : await agentSessionEventLog({ limit: 2000 });
      for (const event of fallbackHistory) {
        events.emit(event.type, event.payload);
        if (event.type === "profile/reloaded" || event.type === "pi/extensions-reloaded" || event.type === "typert/registry-changed") {
          recordRendererDiagnostic("profile-reload-replay", { event: event.type, sequence: event.sequence });
          await this.reloadDiscoveredProfile();
        }
      }
      return fallbackHistory.reduce((highest, event) => Math.max(highest, event.sequence ?? 0), 0);
    },

	getPendingRendererTransactionId(): string | null {
		return pendingRendererTransactionId;
	},
	async reportRendererReceipt(surface: string, details?: Record<string, unknown>): Promise<boolean> {
		if (!pendingRendererTransactionId) return false;
		await reportRendererReloadReceipt(surface, details ?? {});
		return true;
	},
	
	    dispose() {
      void loader.dispose().catch(() => undefined);
      for (const dispose of discoveredRemoteDisposers.splice(0).reverse()) void dispose();
      discoveredRemoteContributions = [];
      const globalScope = globalThis as typeof globalThis & { __ModuleLoader__?: unknown; __DSH_BOOT__?: unknown };

      if (installedModuleLoader && globalScope.__ModuleLoader__ === installedModuleLoader) {
        globalScope.__ModuleLoader__ = previousModuleLoader;
      }
      if (installedBootGraph && globalScope.__DSH_BOOT__ === installedBootGraph) {
        globalScope.__DSH_BOOT__ = previousBootGraph;
      }
      clientModuleTarget = null;
      clientModules?.dispose();
      clientModules = null;
      installedModuleLoader = null;
      installedBootGraph = undefined;
		events.emit("renderer/disposed", {});
	},
	registerUserProfile(profile: RendererPluginProfile) {
		if (!userProfiles.includes(profile)) userProfiles = [...userProfiles, profile];
	},
	async loadCordisPatch(source: string, scope: Record<string, unknown> = {}) {
		const parsed = parseCordisPatch(source);
		const expressionScope = { ...scope, ctx: context };
		const layers = parsed.layers.map((layer) => patchRowsToApp(layer.rows, expressionScope));
		const composed = composePluginPatches([], layers as never[][]);
		const desired = composed.map((entry) => ({
			id: entry.id,
			moduleId: entry.moduleId,
			name: entry.name,
			config: entry.config,
			inject: entry.inject,
			external: entry.external,
			immediately: entry.immediately,
			disabled: entry.disabled,
			group: entry.group,
			children: entry.children as RendererPluginEntry["children"] | undefined,
		}));
		const missing: RendererPluginEntry[] = [];
		const updates: RendererPluginEntry[] = [];
		for (const entry of desired) {
			let current: string | undefined;
			try { current = loader.resolve(entry.id).status.state; } catch {   }
			if (current === undefined || current === "failed") {

				if (current === "failed") {
					try { await loader.remove(entry.id); } catch {   }
				}
				missing.push(entry);
				continue;
			}
			if (current === "disabled") {

				if (entry.disabled === false) updates.push(entry);
				continue;
			}

			const existing = loader.resolve(entry.id).options;
			if (!entriesEqual(existing, entry)) updates.push(entry);
		}
		if (missing.length) await loader.load(missing);
		for (const entry of updates) {
			try { await loader.update(entry.id, entry); }
			catch (error) { events.emit("plugin/failed", { id: entry.id, name: entry.name, error: String(error) }); }
		}
	},
  };
}

let transactionReceiptsWired = false;
export function wireTransactionReceipts(runtime: RendererPluginRuntime): void {
  if (transactionReceiptsWired) return;
  transactionReceiptsWired = true;
  runtime.events.on("plugin/transaction-start", (payload) => {
    const id = (payload as { transactionId?: unknown } | null | undefined)?.transactionId;
    captureRendererReceiptTransaction(typeof id === "string" ? id : null);
  });
  runtime.events.on("plugin/transaction-complete", () => {
    pendingRendererTransactionId = null;
  });
  runtime.events.on("plugin/transaction-failed", () => {
    pendingRendererTransactionId = null;
  });
  runtime.events.on("plugin/transaction-phase", (payload) => {
    const phase = (payload as { phase?: unknown } | null | undefined)?.phase;
    if (phase !== "renderer") return;
    void (async () => {
      try {
        await runtime.reloadDiscoveredProfile();
        await runtime.reportRendererReceipt("renderer", { reloaded: true });
      } catch (error) {
        recordRendererDiagnostic("renderer-phase-receipt-error", { error: String(error) });
        try {
          await runtime.reportRendererReceipt("renderer", { reloaded: false, error: String(error) });
        } catch (nested) {
          recordRendererDiagnostic("renderer-phase-receipt-error-nested", { error: String(nested) });
        }
      }
    })();
  });
}
export function getRendererPluginRuntime(): RendererPluginRuntime {
  if (!singleton) singleton = buildRuntime();
  return singleton;
}

export async function loadRendererPluginProfile(
	profile: RendererPluginProfile,
): Promise<RendererPluginStatus[]> {
	const runtime = getRendererPluginRuntime();
	runtime.registerUserProfile(profile);
	const missing: RendererPluginEntry[] = [];
	const updates: RendererPluginEntry[] = [];
	for (const entry of materializeRendererProfile(profile)) {
		let current: string | undefined;
		try { current = runtime.loader.resolve(entry.id).status.state; } catch {   }
		if (current === undefined || current === "failed") {
			if (current === "failed") {
				try { await runtime.loader.remove(entry.id); } catch {   }
			}
			missing.push(entry);
			continue;
		}
		if (current === "disabled") {
			if (entry.disabled === false) updates.push(entry);
			continue;
		}
		if (!entriesEqual(runtime.loader.resolve(entry.id).options, entry)) updates.push(entry);
	}
	if (missing.length) await runtime.loader.load(missing);
	for (const entry of updates) await runtime.loader.update(entry.id, entry);
	return runtime.loader.list();
}

export async function loadRendererPlugin(
  plugin: RendererPlugin,
  config?: unknown,
): Promise<() => Promise<void>> {
  const runtime = getRendererPluginRuntime();
  const entry: RendererPluginEntry = {
    id: plugin.id ?? plugin.name ?? "renderer-plugin",
    name: plugin.name ?? "renderer-plugin",
    config,
  };
  await runtime.loader.loadPlugins([entry], new Map([[entry.id, plugin]]));

  return async () => {
    try { await runtime.loader.remove(entry.id); }
    catch (error) { runtime.events.emit("plugin/failed", { id: entry.id, name: entry.name, error: String(error) }); }
  };
}

export async function loadCordisPatch(
  source: string,
  scope: Record<string, unknown> = {},
): Promise<void> {
  const runtime = getRendererPluginRuntime();
  await runtime.loadCordisPatch(source, scope);
}

export async function startRendererPluginEventBridge(): Promise<() => void> {
  const runtime = getRendererPluginRuntime();
  wireTransactionReceipts(runtime);
  let replaying = true;
  const pending: AppPluginEvent[] = [];
  let lastReplayedSequence = 0;
  let stopped = false;
  let ipcUnlisten: (() => void) | undefined;
  let transportClose: (() => void | Promise<void>) | undefined;
  let transportAbort: AbortController | undefined;
  let transportDisconnected = false;
  const deliveredSequences = new Set<number>();

  const eventFromTransport = (event: HarnessTransportEvent): AppPluginEvent | undefined => {
    const payload = event.payload && typeof event.payload === "object"
      ? event.payload as Record<string, unknown>
      : undefined;
    if (event.type === "session/event") {
      const nested = payload?.payload && typeof payload.payload === "object"
        ? payload.payload as Record<string, unknown>
        : undefined;
      const eventSequence = typeof payload?.eventSequence === "number"
        ? payload.eventSequence
        : typeof payload?.sequence === "number" ? payload.sequence : undefined;
      if (nested && typeof nested.type === "string") {
        return {
          type: nested.type,
          payload: nested.payload,
          ...(eventSequence === undefined ? {} : { sequence: eventSequence }),
          ...(typeof nested.timestamp === "string" ? { timestamp: nested.timestamp } : {}),
          ...(typeof nested.sessionId === "string" ? { sessionId: nested.sessionId } : {}),
        };
      }
      return { type: event.type, payload: event.payload, ...(eventSequence === undefined ? {} : { sequence: eventSequence }) };
    }
    if (event.type === "plugin/event") {
      if (payload && typeof payload.type === "string") {
        return {
          type: payload.type,
          payload: payload.payload,
          ...(typeof payload.sequence === "number" ? { sequence: payload.sequence } : {}),
        };
      }
      return { type: event.type, payload: event.payload };
    }
    return { type: event.type, payload: event.payload };
  };

  const deliverLive = (event: AppPluginEvent): void => {
    runtime.events.emit(event.type, event.payload);
    // Main persists session/deleted and harness relays it as session/removed. Apply it to
    // the sidebar store too, so replayed creates cannot bring a deleted chat back.
    if (event.type === "session/deleted" || event.type === "session/removed") {
      const payload = event.payload && typeof event.payload === "object"
        ? event.payload as { sessionId?: unknown }
        : undefined;
      if (typeof payload?.sessionId === "string") {
        useSessionsStore.getState().remove(payload.sessionId);
      }
    }
    if (event.type === "pi/reload-failed") {
      const payload = event.payload && typeof event.payload === "object" ? event.payload as Record<string, unknown> : {};
      const diagnostic = {
        reason: typeof payload.reason === "string" ? payload.reason : "pi-reload",
        error: typeof payload.error === "string" ? payload.error : "unknown reload failure",
        generation: typeof payload.generation === "number" ? payload.generation : undefined,
      };
      recordRendererDiagnostic("pi-reload-failed", diagnostic);
      runtime.events.emit("renderer/pi-reload-failed", diagnostic);
    }
		if (event.type === "profile/reloaded" || event.type === "pi/extensions-reloaded" || event.type === "typert/registry-changed") {
			void runtime.reloadDiscoveredProfile().catch((error) => {
				recordRendererDiagnostic("profile-reload-failed", { event: event.type, error: String(error) });
				runtime.events.emit("renderer/profile-reload-failed", { error: String(error) });
			});
    }
  };
  const handleLive = (event: AppPluginEvent): void => {
    recordRendererDiagnostic("plugin-event-received", { type: event.type, sequence: event.sequence, replaying });
    if (replaying) {
      pending.push(event);
      return;
    }
    if (typeof event.sequence === "number") {
      if (deliveredSequences.has(event.sequence)) return;
      deliveredSequences.add(event.sequence);
    }
    deliverLive(event);
  };

  const subscribeIpc = async (): Promise<void> => {
    if (stopped || ipcUnlisten) return;
    ipcUnlisten = await agentOnPluginEvent(handleLive);
    recordRendererDiagnostic("plugin-event-ipc-subscribed", {});
  };

  const onTransportDisconnect = (): void => {
    if (stopped || transportDisconnected) return;
    transportDisconnected = true;
    void (async () => {
      transportAbort?.abort();
      const close = transportClose;
      transportClose = undefined;
      if (close) await close();
      await subscribeIpc();
    })();
  };

  const harnessAvailable = async (): Promise<boolean> => {
    try {
      const address = await Promise.race([
        invokeElectron<{ baseUrl?: string }>("harness:address"),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 200)),
      ]);
      return typeof address?.baseUrl === "string" && address.baseUrl.length > 0;
    } catch {
      return false;
    }
  };

  if (await harnessAvailable()) {
    recordRendererDiagnostic("plugin-event-transport-attempt", {});
    transportAbort = new AbortController();
    try {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const opened = await Promise.race([
        runtime.transport.open(
          transportAbort.signal,
          (event) => {
            const mapped = eventFromTransport(event);
            if (mapped) handleLive(mapped);
          },
          onTransportDisconnect,
        ),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            transportAbort?.abort();
            reject(new Error("App Harness transport open timed out"));
          }, 5_000);
        }),
      ]).finally(() => {
        if (timeout) clearTimeout(timeout);
      });
      transportClose = opened.close;
      recordRendererDiagnostic("plugin-event-transport-open", {});
      await subscribeIpc();
    } catch {
      transportAbort.abort();
      transportAbort = undefined;
      await subscribeIpc();
      recordRendererDiagnostic("plugin-event-transport-fallback", {});
    }
  } else {
    await subscribeIpc();
  }

  await runtime.loadBuiltinProfile();
  await runtime.loadDiscoveredProfile();
  // Event replay must never abort startup: without it the renderer keeps working over the
  // main-process IPC bridge, and late events still arrive there.
  try {
    lastReplayedSequence = await runtime.replayMainEvents();
  } catch (error) {
    recordRendererDiagnostic("plugin-event-replay-failed", { error: String(error) });
  }
  recordRendererDiagnostic("plugin-event-replay-complete", { lastReplayedSequence, pending: pending.length });
  replaying = false;
  const queued = pending
    .filter((event) => typeof event.sequence !== "number" || event.sequence > lastReplayedSequence)
    .sort((left, right) => (left.sequence ?? Number.MAX_SAFE_INTEGER) - (right.sequence ?? Number.MAX_SAFE_INTEGER));
  for (const event of queued) handleLive(event);

  void runtime.reloadDiscoveredProfile().catch((error) => {
    recordRendererDiagnostic("profile-reload-startup-failed", { error: String(error) });
  });
  return () => {
    stopped = true;
    ipcUnlisten?.();
    ipcUnlisten = undefined;
    transportAbort?.abort();
    transportAbort = undefined;
    const close = transportClose;
    transportClose = undefined;
    if (close) void close();
    runtime.dispose();
    singleton = null;
  };
}

export function useRendererContributions(kind: RendererContribution["kind"]): RendererContribution[] {
  const runtime = getRendererPluginRuntime();
  const [snapshot, setSnapshot] = useState<RendererContribution[]>(() =>
    runtime.contributions.list().filter((c) => c.kind === kind && c.payload.internal !== true),
  );
  useEffect(() => {
    const refresh = () => setSnapshot(runtime.contributions.list().filter((c) => c.kind === kind && c.payload.internal !== true));
    refresh();
    return runtime.contributions.subscribe(refresh);
  }, [kind, runtime]);
  return snapshot;
}

export interface RendererSlotEntry {
  options: Record<string, unknown>;
  component: unknown;
  registrant?: string;
}

export function useRendererSlot(name: string): RendererSlotEntry[] {
  const runtime = getRendererPluginRuntime();
  const [snapshot, setSnapshot] = useState<RendererSlotEntry[]>(() => {
    const slots = runtime.context.get("slots") as { entriesOfSlot?: (slot: string) => RendererSlotEntry[]; entries?: (slot: string) => RendererSlotEntry[] } | undefined;
    return slots?.entriesOfSlot?.(name) ?? slots?.entries?.(name) ?? [];
  });
  useEffect(() => {
    const slots = runtime.context.get("slots") as {
      entriesOfSlot?: (slot: string) => RendererSlotEntry[];
      entries?: (slot: string) => RendererSlotEntry[];
      subscribe?: (slot: string, listener: () => void) => () => void;
    } | undefined;
    const refresh = () => setSnapshot([...(slots?.entriesOfSlot?.(name) ?? slots?.entries?.(name) ?? [])]);
    refresh();
    return slots?.subscribe?.(name, refresh) ?? (() => undefined);
  }, [name, runtime]);
  return snapshot;
}

export function useRendererSlotEntries(name: string): RendererSlotEntry[] {
  return useRendererSlot(name);
}

export function useMainPluginStatus(): AppPluginStatus[] {
  const inventory = useMainPluginInventory();
  return [...inventory.entries, ...inventory.ninsorAgentExtensions].map((entry) => ({
    ...entry,
    kind: entry.kind ?? "cordis",
  }));
}

export function useMainPluginInventory(refreshKey = 0): AppPluginInventory {
  const runtime = getRendererPluginRuntime();
  const [snapshot, setSnapshot] = useState<AppPluginInventory>({ entries: [], ninsorAgentExtensions: [], renderers: [], packages: [], providers: [] });
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const inventory = typeof agentPluginInventory === "function"
          ? await agentPluginInventory()
          : { entries: await agentListPlugins(), ninsorAgentExtensions: [], renderers: [], packages: [], providers: [] } as AppPluginInventory;
        if (!cancelled) setSnapshot(inventory);
      } catch {
         
      }
    };
    void refresh();
    const offs: Array<() => void> = [
    runtime.events.on("plugin/loaded", refresh),
      runtime.events.on("plugin/unloaded", refresh),
      runtime.events.on("plugin/failed", refresh),
      runtime.events.on("plugin/provider-registry-changed", refresh),
      runtime.events.on("plugin/ready", refresh),
      runtime.events.on("profile/loaded", refresh),
      runtime.events.on("profile/reloaded", refresh),
      runtime.events.on("pi/extensions-reloaded", refresh),
      runtime.events.on("plugin/transaction-complete", refresh),
      runtime.events.on("plugin/transaction-failed", refresh),
      runtime.events.on("profile/failed", refresh),
      runtime.events.on("pi/extensions-resolved", refresh),
      runtime.events.on("pi/extension-failed", refresh),
      runtime.events.on("pi/extension-disabled", refresh),

      runtime.events.on("pi/extension-needs-review", refresh),
    ];
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, [refreshKey, runtime]);
  return snapshot;
}

export function usePluginSnapshot(refreshKey = 0): import("@app/pluginHost").PluginSnapshot | null {
  const [snapshot, setSnapshot] = useState<import("@app/pluginHost").PluginSnapshot | null>(null);
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const next = await agentPluginSnapshot();
        if (!cancelled) setSnapshot(next);
      } catch {
         
      }
    };
    void refresh();

    const runtime = getRendererPluginRuntime();
    const events = runtime?.events;
    if (!events || typeof events.on !== "function") {
      return () => { cancelled = true; };
    }
    const off = events.on("plugin/snapshot", refresh);
    return () => { cancelled = true; off(); };
  }, [refreshKey]);
  return snapshot;
}

export function usePluginReadiness(refreshKey = 0): PluginReadinessSnapshot {
  const runtime = getRendererPluginRuntime();
  const [snapshot, setSnapshot] = useState<PluginReadinessSnapshot>(() => ({
    version: 1,
    phase: "idle",
    generation: 0,
    updatedAt: new Date(0).toISOString(),
    main: { loaded: 0, pending: 0, failed: 0, disabled: 0, degraded: 0 },
    pi: { loaded: 0, pending: 0, failed: 0, disabled: 0, degraded: 0 },
  }));
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void agentPluginReadiness().then((value) => {
        if (!cancelled) setSnapshot(value);
      }).catch(() => undefined);
    };
    refresh();

    const events = runtime?.events;
    if (!events || typeof events.on !== "function") {
      return () => { cancelled = true; };
    }
    const offs = [
      events.on("plugin/readiness", refresh),
      events.on("plugin/transaction-start", refresh),
      events.on("plugin/transaction-start", (payload) => {
        const id = (payload as { transactionId?: unknown } | null | undefined)?.transactionId;
        captureRendererReceiptTransaction(typeof id === "string" ? id : null);
      }),
      events.on("plugin/transaction-complete", refresh),
      events.on("plugin/transaction-complete", () => {
        pendingRendererTransactionId = null;
      }),
      events.on("plugin/transaction-failed", refresh),
      events.on("plugin/transaction-failed", () => {
        pendingRendererTransactionId = null;
      }),
      events.on("pi/extensions-reloaded", refresh),
    ];
    return () => {
      cancelled = true;
      offs.forEach((off) => off());
    };
  }, [refreshKey, runtime]);
  return snapshot;
}
