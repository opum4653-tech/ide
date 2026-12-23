/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { type AgentHostState } from "../../../../../../packages/agents/main/src/core/stateShape";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { discoveredPiPackagePaths } from "../pi/piExtensionDiscovery";
import {
  applyPiExtensionOverrides,
  builtinPiExtensionFactories,
  mergePiExtensionStatuses,
  piExtensionsResolvedPayload,
  resolvePiExtensions,
  type PiExtensionResolutionOptions,
  type PiExtensionStatus,
} from "../pi/piExtensions";
import type { AppPiExtensionSpec } from "@app/plugin-host";
import { createPiHooksExtension, type HookRuntimeConfig, type HookShellRunner } from "../core/agentHooks";
import { createPiPlanModeExtension } from "../pi/piPlanMode";
import { createPiOutputStyleExtension } from "../pi/piOutputStyle";
import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { HookPermissionRequest } from "../core/agentHooks";
import { getNeedsReviewGate } from "../permissions/needsReviewSingleton";
import { readExtensionPolicyConfigSync } from "../piResources/config";
import { defaultAgentWorkspaceDir } from "../../../../../../packages/agents/main/src/core/hostPaths";
import { createBrainExtensionFactory } from "../../../../../../packages/agents/brain/src";

let state: AgentHostState | null = null;
const factoryBoundCwd = new WeakMap<ExtensionFactory, string>();

function readProfileDependencyNames(profilePackageJson: string | undefined): string[] {
  if (!profilePackageJson) return [];
  try {
    const parsed = JSON.parse(readFileSync(profilePackageJson, "utf8")) as {
      dependencies?: Record<string, unknown>;
    };
    return Object.keys(parsed.dependencies ?? {}).filter((name) => name.trim().length > 0);
  } catch {
    return [];
  }
}

let emitPluginEventImpl: (type: string, payload: unknown) => void = () => undefined;
let telemetrySinkImpl: () => unknown = () => undefined;
let resolveProfileDirectoryImpl: () => string = () => "";
let requestHookPermissionImpl: (title: string, message: string, request?: HookPermissionRequest) => Promise<unknown> = async () => undefined;
let createRequireImpl: (path: string) => { resolve: (id: string) => string } = () => ({ resolve: (id) => id });
let createPiToolExtensionImpl: () => ExtensionFactory = () => () => undefined;

export interface InstallPiExtensionConfigureDeps {
  state: AgentHostState;
  emitPluginEvent: (type: string, payload: unknown) => void;
   
  telemetrySink?: () => unknown;
   
  resolveProfileDirectory?: () => string;
  requestHookPermission?: (
    title: string,
    message: string,
    request?: HookPermissionRequest,
  ) => Promise<unknown>;
  createRequire?: (path: string) => { resolve: (id: string) => string };
  createPiToolExtension?: () => ExtensionFactory;
}

export function installPiExtensionConfigure(deps: InstallPiExtensionConfigureDeps): void {
  if (deps.state) state = deps.state;
  if (deps.emitPluginEvent) emitPluginEventImpl = deps.emitPluginEvent;

  if (deps.telemetrySink) telemetrySinkImpl = deps.telemetrySink;
  if (deps.resolveProfileDirectory) resolveProfileDirectoryImpl = deps.resolveProfileDirectory;
  if (deps.requestHookPermission) requestHookPermissionImpl = deps.requestHookPermission;
  if (deps.createRequire) createRequireImpl = deps.createRequire;
  if (deps.createPiToolExtension) createPiToolExtensionImpl = deps.createPiToolExtension;
}

export function __resetPiExtensionConfigureForTest(): void {
  state = null;
  emitPluginEventImpl = () => undefined;
  telemetrySinkImpl = () => undefined;
  resolveProfileDirectoryImpl = () => "";
  requestHookPermissionImpl = async () => undefined;
  createRequireImpl = () => ({ resolve: (id) => id });
  createPiToolExtensionImpl = () => () => undefined;
}

export function configurePiExtensions(
  manifestSpecs: readonly AppPiExtensionSpec[],
): void {
  if (!state) throw new Error("pi-extension-configure: not installed");
  if (state.piExtensionPolicy.allowlistPackageNames.length === 0 && state.piExtensionPolicy.denylistPackageNames.length === 0) {
    state.piExtensionPolicy = readExtensionPolicyConfigSync();
  }

  const profileDependencyNames = readProfileDependencyNames(state.profilePackageJson);
  const effectiveAllowlist = [
    ...new Set([...state.piExtensionPolicy.allowlistPackageNames, ...profileDependencyNames]),
  ];
  const specs = applyPiExtensionOverrides(manifestSpecs, state.piExtensionOverrides);
  const telemetry = telemetrySinkImpl() as Parameters<typeof resolvePiExtensions>[1] extends infer _ ? never : never;

  const needsReviewGate = getNeedsReviewGate();
  const needsReviewIds = Array.isArray(state.piExtensionNeedsReviewIds)
    ? state.piExtensionNeedsReviewIds
    : [];
  const resolutionOptions: PiExtensionResolutionOptions = {
    profileDir: resolveProfileDirectoryImpl(),
    resolveSource: (source) => {
      if (!state!.profilePackageJson) {
        throw new Error("Pi extension profile is not initialized");
      }
      return createRequireImpl(state!.profilePackageJson).resolve(source);
    },
    emit: emitPluginEventImpl,
    resolveService: (owner) => state!.context?.get(owner),
    ...(telemetry ? { telemetrySink: telemetry as any } : {}),
    needsReviewGate,
    ...(needsReviewIds.length > 0 ? { needsReviewIds } : {}),
    allowlistPackageNames: effectiveAllowlist,
    denylistPackageNames: state.piExtensionPolicy.denylistPackageNames,
  };
  const resolution = resolvePiExtensions(specs, resolutionOptions);

  state.piExtensionStatuses = [
    ...specs
      .filter((spec) => spec.enabled === false)
      .map((spec) => ({
        id: spec.id,
        name: spec.id,
        kind: "pi" as const,
        state: "disabled" as const,
        ...(spec.source ? { source: spec.source } : {}),
        builtIn: !spec.source,
        managed: true,
      })),
    ...resolution.resolved.map((entry) => ({
      id: entry.id,
      name: entry.id,
      kind: "pi" as const,
      state: "pending" as const,
      source: entry.source,
      builtIn: entry.builtIn,
      managed: true,
      ...(entry.mode ? { mode: entry.mode } : {}),
      ...(entry.adapter ? { adapter: entry.adapter } : {}),
      ...(entry.commands ? { commands: entry.commands } : {}),
    })),
    ...resolution.diagnostics
      .filter((diagnostic) => diagnostic.state !== "disabled")
      .map((diagnostic) => ({
        id: diagnostic.id,
        name: diagnostic.id,
        kind: "pi" as const,
        state: diagnostic.state === "blocked" || diagnostic.state === "denied" ? "disabled" as const : "failed" as const,
        managed: true,

        ...(diagnostic.state === "blocked" || diagnostic.state === "denied"
          ? { disabledReason: "policy" as const }
          : {}),
        ...(diagnostic.error ? { error: diagnostic.error } : {}),
      })),
  ];

  const mergedExtensionPaths = [...new Set([
    ...state.profilePiResourcePaths.extensions,
    ...state.piMarketplaceResourcePaths.extensions,
    ...resolution.paths,
    ...discoveredPiPackagePaths(),
  ])];
  state.piExtensionPaths.splice(
    0,
    state.piExtensionPaths.length,
    ...mergedExtensionPaths,
  );

  const toolExtension =
    state.piExtensionFactories.find((extension) => extension.name === "app-pi-tools") ?? {
      name: "app-pi-tools",
      factory: createPiToolExtensionImpl(),
      hidden: true as const,
    };

  const planExtension =
    state.piExtensionFactories.find((extension) => extension.name === "app-pi-plan-mode") ?? {
      name: "app-pi-plan-mode",
      factory: createPiPlanModeFactoryImpl(),
      hidden: true as const,
    };

  const outputStyleExtension =
    state.piExtensionFactories.find((extension) => extension.name === "app-pi-output-style") ?? {
      name: "app-pi-output-style",
      factory: createPiOutputStyleExtension({
        resolveCwd: () => resolve(state?.cwd ?? defaultAgentWorkspaceDir()),
      }),
      hidden: true as const,
    };

  const hooksExtension =
    state.piExtensionFactories.find((extension) => extension.name === "app-pi-hooks") ?? {
      name: "app-pi-hooks",
      factory: createPiHooksExtension(
        () => state!.hookConfigs as readonly HookRuntimeConfig[],
        emitPluginEventImpl,
        {
          confirm: (title: string, message: string, request?: HookPermissionRequest) =>
            requestHookPermissionImpl(title, message, request) as Promise<any>,
          resolveShellRunner: () => state!.context?.get("hookShell") as HookShellRunner | undefined,
        },
      ),
      hidden: true as const,
    };

  const targetCwd = resolve(state.cwd ?? defaultAgentWorkspaceDir());
  const findCwdBoundBuiltin = (name: string) => {
    const existing = state!.piExtensionFactories.find((extension) => extension.name === name);
    if (!existing) return undefined;
    const bound = factoryBoundCwd.get(existing.factory);
    if (bound !== undefined && bound !== targetCwd) return undefined;
    return existing;
  };
  const tagCwdBuiltin = <T extends { name: string; factory: ExtensionFactory; hidden: true } | null>(entry: T): T => {
    if (entry) factoryBoundCwd.set(entry.factory, targetCwd);
    return entry;
  };

  const mountBuiltin = (
    name: string,
    config: Record<string, unknown>,
    cwdScoped = true,
    includeTelemetry = false,
  ) => {
    const existing = cwdScoped
      ? findCwdBoundBuiltin(name)
      : state!.piExtensionFactories.find((extension) => extension.name === name);
    if (existing) return existing;
    const factory = builtinPiExtensionFactories[name];
    if (!factory) return null;
    const t = includeTelemetry ? telemetrySinkImpl() : undefined;
    const built = {
      name,
      factory: factory(emitPluginEventImpl, config, {
        profileDir: resolveProfileDirectoryImpl(),
        resolveSource: (source: string) => {
          if (!state!.profilePackageJson) throw new Error("Pi extension profile is not initialized");
          return createRequireImpl(state!.profilePackageJson).resolve(source);
        },
        emit: emitPluginEventImpl,
        resolveService: (owner: string) => state!.context?.get(owner),
        ...(t ? { telemetrySink: t as any } : {}),
      } satisfies PiExtensionResolutionOptions),
      hidden: true as const,
    };
    return cwdScoped ? tagCwdBuiltin(built) : built;
  };

  const sandboxRuntime = state!.context?.get("sandbox") as
    | { confine(argv: readonly string[], policy?: { mode?: string; workspaceRoot?: string }): { argv: readonly string[]; enforcement: string } }
    | undefined;
  const applyPatchExtension = mountBuiltin(
    "app-apply-patch",
    { trustedCwd: targetCwd, ...(sandboxRuntime ? { sandbox: sandboxRuntime } : {}) },
    true,
    true,
  );
  const memoryExtension = mountBuiltin("app-memory", { cwd: targetCwd });
  const webToolsExtension = mountBuiltin("app-web-tools", {}, false);
  const gitToolsExtension = mountBuiltin("app-git-tools", { cwd: targetCwd });
  const diagnosticsToolsExtension = mountBuiltin("app-diagnostics-tools", { cwd: targetCwd });
  const repoMapToolsExtension = mountBuiltin("app-repomap-tools", { cwd: targetCwd });

  const fallbackCwd = targetCwd;
  const fsToolsExtension = mountBuiltin("appFsTools", { cwd: fallbackCwd });
  const astToolsExtension = mountBuiltin("appAstTools", { cwd: fallbackCwd });
  const gitExtToolsExtension = mountBuiltin("appGitExt", { cwd: fallbackCwd });
  const termToolsExtension = mountBuiltin("appTermTools", { cwd: fallbackCwd });
  const buildToolsExtension = mountBuiltin("appBuildTools", { cwd: fallbackCwd });
  const debugToolsExtension = mountBuiltin("appDebugTools", { cwd: fallbackCwd });
  const browserToolsExtension = mountBuiltin("appBrowserTools", { cwd: fallbackCwd });
  const dataToolsExtension = mountBuiltin("appDataTools", { cwd: fallbackCwd });
  const ideToolsExtension = mountBuiltin("appIdeTools", { cwd: fallbackCwd });
  const notebookToolsExtension = mountBuiltin("appNotebookTools", { cwd: fallbackCwd });
  const flowToolsExtension = mountBuiltin("appFlowTools", { cwd: fallbackCwd });
  const orchToolsExtension = mountBuiltin("appOrchTools", { cwd: fallbackCwd });
  const contextEngineExtension = mountBuiltin("appContextEngine", { cwd: fallbackCwd, skipPromptHook: true });
  const rewindService = state!.context?.get("rewind") as
    | { captureBeforeMutation?: (sessionId: string, toolCallId: string, toolName: string, args: unknown) => Promise<void> }
    | undefined;
  const guardExtension = mountBuiltin("appGuard", {
    cwd: fallbackCwd,
    ...(rewindService?.captureBeforeMutation ? { onBeforeMutation: rewindService.captureBeforeMutation } : {}),
  });
  const routerExtension = mountBuiltin("appRouter", {}, false);
  const brainExtension =
    findCwdBoundBuiltin("appBrain") ??
    tagCwdBuiltin({
      name: "appBrain",
      factory: createBrainExtensionFactory(fallbackCwd),
      hidden: true as const,
    });

  const builtIns: Array<{ name: string; factory: ExtensionFactory; hidden: true }> = [
    toolExtension,
    planExtension,
    outputStyleExtension,
    hooksExtension,
  ];
  if (applyPatchExtension) builtIns.push(applyPatchExtension);
  if (memoryExtension) builtIns.push(memoryExtension);
  if (webToolsExtension) builtIns.push(webToolsExtension);
  if (gitToolsExtension) builtIns.push(gitToolsExtension);
  if (diagnosticsToolsExtension) builtIns.push(diagnosticsToolsExtension);
  if (repoMapToolsExtension) builtIns.push(repoMapToolsExtension);
  if (fsToolsExtension) builtIns.push(fsToolsExtension);
  if (astToolsExtension) builtIns.push(astToolsExtension);
  if (gitExtToolsExtension) builtIns.push(gitExtToolsExtension);
  if (termToolsExtension) builtIns.push(termToolsExtension);
  if (buildToolsExtension) builtIns.push(buildToolsExtension);
  if (debugToolsExtension) builtIns.push(debugToolsExtension);
  if (browserToolsExtension) builtIns.push(browserToolsExtension);
  if (dataToolsExtension) builtIns.push(dataToolsExtension);
  if (ideToolsExtension) builtIns.push(ideToolsExtension);
  if (notebookToolsExtension) builtIns.push(notebookToolsExtension);
  if (flowToolsExtension) builtIns.push(flowToolsExtension);
  if (orchToolsExtension) builtIns.push(orchToolsExtension);
  if (contextEngineExtension) builtIns.push(contextEngineExtension);
  if (guardExtension) builtIns.push(guardExtension);
  if (routerExtension) builtIns.push(routerExtension);
  builtIns.push(brainExtension);

  state.piExtensionFactories.splice(
    0,
    state.piExtensionFactories.length,
    ...builtIns,
    ...resolution.factories,
  );

  for (const diagnostic of resolution.diagnostics) {

    const type =
      diagnostic.state === "blocked" || diagnostic.state === "denied"
        ? "pi/extension-needs-review"
        : diagnostic.state === "disabled"
          ? "pi/extension-disabled"
          : "pi/extension-failed";
    emitPluginEventImpl(type, diagnostic);
  }
  emitPluginEventImpl("pi/extensions-resolved", piExtensionsResolvedPayload(resolution));
}

export function reportPiExtensionErrors(): void {
  if (!state) throw new Error("pi-extension-configure: not installed");
  const errors = new Map<string, string>();
  for (const error of state.piResourceLoader?.getExtensions().errors ?? []) {
    errors.set(error.path, error.error);
    emitPluginEventImpl("pi/extension-failed", {
      id: error.path,
      state: "failed",
      path: error.path,
      error: error.error,
    });
  }
  state.piExtensionStatuses = state.piExtensionStatuses.map((status) => {
    if (status.state === "disabled" || status.state === "failed") return status;
    const error = status.source ? errors.get(status.source) : undefined;
    return error
      ? {
          ...status,
          state: "failed" as const,
          health: "failed" as const,
          disabledReason: "load-failed" as const,
          diagnostics: [error],
          error,
        }
      : {
          ...status,
          state: "loaded" as const,
          health: "healthy" as const,
          disabledReason: undefined,
          diagnostics: undefined,
          loadedAt: (status as PiExtensionStatus).loadedAt ?? new Date().toISOString(),
        };
  });
  state.piExtensionStatuses = mergePiExtensionStatuses(
    state.piExtensionStatuses,
    (state.piResourceLoader?.getExtensions().extensions ?? []).map((extension) => ({
      path: extension.path,
      resolvedPath: extension.resolvedPath,
      hidden: extension.hidden,
      sourceInfo: extension.sourceInfo
        ? {
            scope: extension.sourceInfo.scope,
            origin: extension.sourceInfo.origin,
            ...(extension.sourceInfo.baseDir ? { baseDir: extension.sourceInfo.baseDir } : {}),
          }
        : undefined,
    })),
    [...errors.entries()].map(([path, error]) => ({ path, error })),
  );
}

function createPiPlanModeFactoryImpl(): ExtensionFactory {
  return createPiPlanModeExtension({
    resolveController: () => state!.context?.get("plan") as any,
  });
}
