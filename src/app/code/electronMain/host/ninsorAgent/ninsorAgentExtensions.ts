/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, resolve } from "node:path";
import { recordPassthrough, type AppNinsorExtensionSpec } from "@app/pluginHost";
import { createExtensionPolicy, describeExtensionPolicyReport } from "../permissions/extensionPolicy";
import { applyNeedsReviewGate } from "../plugins/ninsorAgentExtensionsNeedsReview";
import { builtinNinsorExtensionFactories, builtinNinsorExtensionIds } from "./ninsorAgentBuiltinFactories";
import { resolveBuiltinNinsorPlugin } from "./ninsorAgentBuiltinManifests";
import {
  compatibilityAdapters,
  createCompatibilityAdapterFactory,
  findCompatibilityAdapter,
} from "./ninsorAgentCompatibilityAdapters";
import type { NinsorAgentExtensionResolution, NinsorAgentExtensionResolutionOptions } from "./ninsorAgentExtensionTypes";

export {
  applyNinsorExtensionOverrides,
  mergeNinsorExtensionStatuses,
  type CompatibilityCommandSpec,
  type NinsorAgentCompatibilityAdapter,
  type NinsorAgentExtensionLoadError,
  type NinsorAgentExtensionLoadRecord,
  type NinsorAgentExtensionResolution,
  type NinsorAgentExtensionResolutionOptions,
  type NinsorAgentExtensionRuntimeState,
  type NinsorAgentExtensionStatus,
} from "./ninsorAgentExtensionTypes";
export {
  compatibilityAdapters,
  createCompatibilityAdapterFactory,
  describeCompatibilityAdapterCommands,
  describeCompatibilityAdapterCommandsMarkdown,
  findCompatibilityAdapterForPackageName,
} from "./ninsorAgentCompatibilityAdapters";
export {
  BUILTIN_PI_PLUGIN_MANIFESTS,
  BUILTIN_PI_PLUGIN_MANIFEST_BY_ID,
  resolveBuiltinNinsorPlugin,
} from "./ninsorAgentBuiltinManifests";
export {
  builtinNinsorExtensionFactories,
  builtinNinsorExtensionIds,
} from "./ninsorAgentBuiltinFactories";

export function ninsorAgentExtensionsResolvedPayload(
  resolution: Pick<NinsorAgentExtensionResolution, "factories" | "paths" | "resolved">,
): {
  builtins: string[];
  paths: string[];
  availableBuiltins: string[];
  commands: string[];
} {
  return {
    builtins: resolution.factories.map((extension) => extension.name),
    paths: [...resolution.paths],
    availableBuiltins: builtinNinsorExtensionIds(),
    commands: resolution.resolved
      .filter((entry) => entry.mode === "adapter" && entry.commands && entry.commands.length > 0)
      .flatMap((entry) => entry.commands ?? []),
  };
}

export function resolveNinsorExtensions(
  specs: readonly AppNinsorExtensionSpec[],
  options: NinsorAgentExtensionResolutionOptions,
): NinsorAgentExtensionResolution {
  const result: NinsorAgentExtensionResolution = { factories: [], paths: [], resolved: [], diagnostics: [] };

  const policy = createExtensionPolicy({
    allowlistPackageNames: [
      ...compatibilityAdapters.flatMap((entry) => entry.packageNames),
      ...(options.allowlistPackageNames ?? []),
    ],
    ...(options.denylistPackageNames && options.denylistPackageNames.length > 0
      ? { denylistPackageNames: options.denylistPackageNames }
      : {}),
    allowBuiltins: true,
    ...(options.needsReviewIds && options.needsReviewIds.length > 0 ? { needsReviewIds: options.needsReviewIds } : {}),
    ...(options.needsReviewPackageNames && options.needsReviewPackageNames.length > 0 ? { needsReviewPackageNames: options.needsReviewPackageNames } : {}),
  });
  const decisionInput = (spec: AppNinsorExtensionSpec) => ({
    id: typeof spec?.id === "string" ? spec.id : "<unknown>",
    packageName: typeof spec?.source === "string" ? spec.source : undefined,
    builtIn: typeof spec?.id === "string" && spec.id in builtinNinsorExtensionFactories,
  });
  const decisions: Array<{ input: ReturnType<typeof decisionInput>; decision: ReturnType<typeof policy.decide> }> = [];
  for (const spec of specs) {
    if (!spec || typeof spec.id !== "string" || !spec.id.trim()) {
      result.diagnostics.push({ id: String(spec?.id ?? "<unknown>"), state: "failed", error: "Pi extension id is required" });
      continue;
    }
    if (spec.enabled === false) {
      result.diagnostics.push({ id: spec.id, state: "disabled" });
      continue;
    }
    const input = decisionInput(spec);
    const decision = policy.decide(input);
    decisions.push({ input, decision });
    const adapter = findCompatibilityAdapter(spec);
    if (adapter) {
      result.factories.push({
        name: `app-adapter:${spec.id}`,
        factory: createCompatibilityAdapterFactory(spec, adapter, options),
        hidden: true,
      });
      result.resolved.push({
        id: spec.id,
        source: `<adapter:${adapter.owner}>`,
        builtIn: true,
        mode: "adapter",
        adapter: adapter.owner,
        commands: adapter.commands.map((command) => command.name),
      });
      continue;
    }
    const builtin = builtinNinsorExtensionFactories[spec.id];
    if (builtin) {
      const serialized = resolveBuiltinNinsorPlugin(spec.id);
      if (serialized?.config?.passthrough === true) {
        recordPassthrough(`builtin:${spec.id}`, "opted-in", spec.id);
      }
      result.factories.push({ name: spec.id, factory: builtin(options.emit, spec.config, options), hidden: true });
      result.resolved.push({ id: spec.id, source: `<inline:${spec.id}>`, builtIn: true });
      continue;
    }
    if (!spec.source) {
      result.diagnostics.push({ id: spec.id, state: "failed", error: `Unknown Pi extension ${spec.id}; source is required` });
      continue;
    }
    if (decision.action === "deny") {
      result.diagnostics.push({ id: spec.id, state: "failed", error: `Denied by extension policy: ${decision.reason}` });
      continue;
    }
    try {
      const source = isAbsolute(spec.source) ? resolve(spec.source) : options.resolveSource(spec.source);
      result.paths.push(source);
      result.resolved.push({ id: spec.id, source, builtIn: false });
    } catch (error) {
      result.diagnostics.push({ id: spec.id, state: "failed", error: String(error) });
    }
  }

  const report = describeExtensionPolicyReport(decisions);
  options.emit("pi/extension-policy-report", {
    generatedAt: new Date().toISOString(),
    total: report.total,
    allowed: report.allowed,
    denied: report.denied,
    needsReview: report.needsReview,
    decisions: report.entries.map((entry) => ({
      id: entry.input.id,
      packageName: entry.input.packageName,
      builtIn: entry.input.builtIn,
      action: entry.decision.action,
      reason: entry.decision.reason,
    })),
  });

  if (options.needsReviewGate) {
    applyNeedsReviewGate(result, decisions, options.needsReviewGate, options.emit);
  }
  return result;
}
