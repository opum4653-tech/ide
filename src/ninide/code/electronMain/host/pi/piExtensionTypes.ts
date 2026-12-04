/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { NinIDEPiExtensionSpec } from "@ninide/plugin-host";
import type { NeedsReviewGate } from "../hostModules/permissions/needsReviewGate";
import type { ServiceKey, ServiceKeyResolver } from "./piServiceKeys";
import type { NinIDETelemetrySink } from "./piTelemetryBridge";
import type { AdapterToolSpec } from "./piToolBridge";
import type { CompatibilityCommandContext } from "./piCompatibilityCommands";

export interface PiExtensionResolutionOptions {
  profileDir: string;
  resolveSource: (source: string) => string;
  emit: (type: string, payload: unknown) => void;
  telemetrySink?: NinIDETelemetrySink;
  resolveService?: ServiceKeyResolver;
  needsReviewGate?: NeedsReviewGate;
  needsReviewIds?: readonly string[];
  needsReviewPackageNames?: readonly string[];
  allowlistPackageNames?: readonly string[];
  denylistPackageNames?: readonly string[];
}

export interface PiExtensionResolution {
  factories: Array<{ name: string; factory: ExtensionFactory; hidden: true }>;
  paths: string[];
  resolved: Array<{ id: string; source: string; builtIn: boolean; mode?: "native" | "adapter"; adapter?: string; commands?: readonly string[] }>;
  diagnostics: Array<{
    id: string;
    state: "disabled" | "failed" | "blocked" | "denied";
    error?: string;
  }>;
}

export type PiExtensionRuntimeState = "pending" | "loaded" | "disabled" | "failed";

export interface PiExtensionStatus {
  id: string;
  name: string;
  kind: "pi";
  state: PiExtensionRuntimeState;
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

export interface PiExtensionLoadRecord {
  path: string;
  resolvedPath?: string;
  hidden?: boolean;
  sourceInfo?: {
    scope: "user" | "project" | "temporary";
    origin: "package" | "top-level";
    baseDir?: string;
  };
}

export interface PiExtensionLoadError {
  path: string;
  error: string;
}

export interface PiCompatibilityAdapter {
  packageNames: readonly string[];
  capability: string;
  owner: string;
  serviceKey: ServiceKey;
  piPackageHint?: string;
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

export function mergePiExtensionStatuses(
  statuses: readonly PiExtensionStatus[],
  loaded: readonly PiExtensionLoadRecord[],
  errors: readonly PiExtensionLoadError[],
): PiExtensionStatus[] {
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

export function applyPiExtensionOverrides(
  specs: readonly NinIDEPiExtensionSpec[],
  overrides: Record<string, { enabled?: boolean; config?: unknown; passthrough?: boolean }> | undefined,
): NinIDEPiExtensionSpec[] {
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
