/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { AppNinsorExtensionSpec } from "@app/pluginHost";
import type { NeedsReviewGate } from "../permissions/needsReviewGate";
import type { ServiceKey, ServiceKeyResolver } from "./ninsorAgentServiceKeys";
import type { AppTelemetrySink } from "./ninsorAgentTelemetryBridge";
import type { AdapterToolSpec } from "./ninsorAgentToolBridge";
import type { CompatibilityCommandContext } from "./ninsorAgentCompatibilityCommands";

export interface NinsorAgentExtensionResolutionOptions {
  profileDir: string;
  resolveSource: (source: string) => string;
  emit: (type: string, payload: unknown) => void;
  telemetrySink?: AppTelemetrySink;
  resolveService?: ServiceKeyResolver;
  needsReviewGate?: NeedsReviewGate;
  needsReviewIds?: readonly string[];
  needsReviewPackageNames?: readonly string[];
  allowlistPackageNames?: readonly string[];
  denylistPackageNames?: readonly string[];
}

export interface NinsorAgentExtensionResolution {
  factories: Array<{ name: string; factory: ExtensionFactory; hidden: true }>;
  paths: string[];
  resolved: Array<{ id: string; source: string; builtIn: boolean; mode?: "native" | "adapter"; adapter?: string; commands?: readonly string[] }>;
  diagnostics: Array<{
    id: string;
    state: "disabled" | "failed" | "blocked" | "denied";
    error?: string;
  }>;
}

export type NinsorAgentExtensionRuntimeState = "pending" | "loaded" | "disabled" | "failed";

export interface NinsorAgentExtensionStatus {
  id: string;
  name: string;
  kind: "pi";
  state: NinsorAgentExtensionRuntimeState;
  source?: string;
  builtIn?: boolean;
  managed?: boolean;
  sourceScope?: "user" | "project" | "temporary";
  sourceOrigin?: "package" | "top-level";
  sourceBaseDir?: string;
  mode?: "native" | "adapter";
  adapter?: string;
  commands?: readonly string[];
  health?: "healthy" | "degraded" | "failed";
  packageName?: string;
  version?: string;
  diagnostics?: readonly string[];
  disabledReason?: "user" | "policy" | "load-failed";
  toolCount?: number;
  hookCount?: number;
  loadedAt?: string;
  error?: string;
}

export interface NinsorAgentExtensionLoadRecord {
  path: string;
  resolvedPath?: string;
  hidden?: boolean;
  sourceInfo?: {
    scope: "user" | "project" | "temporary";
    origin: "package" | "top-level";
    baseDir?: string;
  };
}

export interface NinsorAgentExtensionLoadError {
  path: string;
  error: string;
}

export interface NinsorAgentCompatibilityAdapter {
  packageNames: readonly string[];
  capability: string;
  owner: string;
  serviceKey: ServiceKey;
  ninsorAgentPackageHint?: string;
  commands: readonly CompatibilityCommandSpec[];
  passthrough?: boolean;
  tools?: readonly AdapterToolSpec[];
}

export interface CompatibilityCommandSpec {
  name: string;
  description: string;
  argumentHint?: string;
  describeInvocation: (service: unknown, args: string) => string | Promise<string>;
  invokeInvocation?: (service: unknown, args: string, context: CompatibilityCommandContext) => Promise<string | undefined>;
}

export function mergeNinsorExtensionStatuses(
  statuses: readonly NinsorAgentExtensionStatus[],
  loaded: readonly NinsorAgentExtensionLoadRecord[],
  errors: readonly NinsorAgentExtensionLoadError[],
): NinsorAgentExtensionStatus[] {
  const result = statuses.filter((status) => status.managed !== false).map((status) => ({ ...status }));
  const findBySource = (source: string, sourceBaseDir?: string) => {
    const exact = result.findIndex((status) => status.source === source || status.id === source);
    if (exact >= 0) return exact;
    if (!sourceBaseDir) return -1;
    return result.findIndex((status) => status.source === sourceBaseDir && status.sourceBaseDir === sourceBaseDir);
  };
  for (const extension of loaded) {
    if (extension.hidden) continue;
    const source = extension.resolvedPath ?? extension.path;
    const sourceInfo = extension.sourceInfo;
    const index = findBySource(source, sourceInfo?.baseDir);
    const sourceMetadata = sourceInfo ? {
      sourceScope: sourceInfo.scope,
      sourceOrigin: sourceInfo.origin,
      ...(sourceInfo.baseDir ? { sourceBaseDir: sourceInfo.baseDir } : {}),
    } : {};
    if (index >= 0) {
      const current = result[index]!;
      result[index] = { ...current, state: "loaded", source, managed: current.managed ?? true, disabledReason: undefined, ...sourceMetadata };
    } else {
      result.push({ id: source, name: extension.path, kind: "pi", state: "loaded", source, builtIn: false, managed: false, ...sourceMetadata });
    }
  }
  for (const failure of errors) {
    const index = findBySource(failure.path);
    if (index >= 0) {
      result[index] = { ...result[index]!, state: "failed", health: "failed", disabledReason: "load-failed", error: failure.error, diagnostics: [failure.error] };
    } else {
      result.push({ id: failure.path, name: failure.path, kind: "pi", state: "failed", source: failure.path, builtIn: false, managed: false, health: "failed", disabledReason: "load-failed", diagnostics: [failure.error], error: failure.error });
    }
  }
  return result;
}

export function applyNinsorExtensionOverrides(
  specs: readonly AppNinsorExtensionSpec[],
  overrides: Record<string, { enabled?: boolean; config?: unknown; passthrough?: boolean }> | undefined,
): AppNinsorExtensionSpec[] {
  return specs.map((spec) => {
    const override = overrides?.[spec.id];
    if (!override) return { ...spec };
    return {
      ...spec,
      ...(override.enabled === undefined ? {} : { enabled: override.enabled }),
      ...(override.config === undefined ? {} : { config: override.config }),
      ...(override.passthrough === undefined ? {} : { passthrough: override.passthrough }),
    };
  });
}
