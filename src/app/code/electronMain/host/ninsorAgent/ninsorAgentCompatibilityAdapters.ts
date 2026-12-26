/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { recordPassthrough, type AppNinsorExtensionSpec } from "@app/pluginHost";
import { setSessionArchived, setSessionPinned } from "../sessions/sessionMetadata";
import type { CompatibilityCommandContext } from "./ninsorAgentCompatibilityCommands";
import { compatibilityAdapters } from "./ninsorAgentCompatibilityRegistry";
import type { CompatibilityCommandSpec, NinsorAgentCompatibilityAdapter, NinsorAgentExtensionResolutionOptions } from "./ninsorAgentExtensionTypes";
import { isNinsorPackageInstalled } from "./ninsorAgentPackageInstalled";
import type { ServiceKey } from "./ninsorAgentServiceKeys";
import { registerAdapterTool, registerDescribeFallbackTool } from "./ninsorAgentToolBridge";

export { compatibilityAdapters };

function packageNameFromSource(source: string): string {
  const normalized = source.replaceAll("\\", "/").replace(/\/index(?:\.[cm]?[jt]sx?)?$/u, "");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.at(-2)?.startsWith("@")) return `${parts.at(-2)}/${parts.at(-1)}`;
  return parts.at(-1) ?? normalized;
}

export function findCompatibilityAdapterForPackageName(packageName: string): NinsorAgentCompatibilityAdapter | undefined {
  if (!packageName) return undefined;
  return compatibilityAdapters.find((entry) => entry.packageNames.includes(packageName));
}

export function findCompatibilityAdapter(spec: AppNinsorExtensionSpec): NinsorAgentCompatibilityAdapter | undefined {
  const candidates = [spec.id, spec.source].filter((value): value is string => Boolean(value)).map(packageNameFromSource);
  const adapter = compatibilityAdapters.find((entry) => entry.packageNames.some((name) => candidates.includes(name)));
  if (!adapter) return undefined;

  if (adapter.passthrough === true && (spec as { passthrough?: boolean }).passthrough !== false) {
    const optedIn = (spec as { passthrough?: boolean }).passthrough === true;
    const installed = !optedIn && adapter.ninsorAgentPackageHint ? isNinsorPackageInstalled(adapter.ninsorAgentPackageHint) : false;
    if (optedIn || installed) {
      recordPassthrough(adapter.capability, optedIn ? "opted-in" : "installed", adapter.owner);
      return undefined;
    }
  }
  return adapter;
}

export function describeCompatibilityAdapterCommands(): Array<CompatibilityCommandSpec & { capability: string; owner: string }> {
  return compatibilityAdapters.flatMap((adapter) =>
    adapter.commands.map((command) => ({ ...command, capability: adapter.capability, owner: adapter.owner })),
  );
}

export function describeCompatibilityAdapterCommandsMarkdown(
  activeAdapters: readonly string[] = [],
): string {
  if (activeAdapters.length === 0) return "";
  const sections: string[] = [
    "## Pi Extension Compatibility Projections",
    "",
    "App takes over the following Pi extension families via same-named slash commands. When `passthrough` is true and the spec declares `passthrough: true`, App lets the native Pi package run; otherwise the third-party package is neither resolved nor executed, and the handler delegates to the App canonical service resolved via `state.context.get(serviceKey)`, falling back to a projection notice when unmounted.",
  ];
  for (const adapter of compatibilityAdapters) {
    if (!activeAdapters.some((id) => adapter.packageNames.includes(id) || id === adapter.capability)) continue;
    const passthroughTag = adapter.passthrough ? " (passthrough allowed)" : "";
    const ninsorAgentPackageHint = adapter.ninsorAgentPackageHint ? ` — after installing \`${adapter.ninsorAgentPackageHint}\`, add \`passthrough: true\` to the spec to let the native Pi package handle it` : "";
    sections.push("", `### \`${adapter.capability}\` → \`${adapter.owner}\` (serviceKey: \`${adapter.serviceKey}\`)${passthroughTag}${ninsorAgentPackageHint}`);
    for (const command of adapter.commands) {
      sections.push(`- \`/${command.name}\` — ${command.description}${command.argumentHint ? ` argument hint: \`${command.argumentHint}\`` : ""}`);
    }
  }
  return sections.join("\n");
}

export function createCompatibilityAdapterFactory(
  spec: AppNinsorExtensionSpec,
  adapter: NinsorAgentCompatibilityAdapter,
  options: NinsorAgentExtensionResolutionOptions,
): ExtensionFactory {
  const emit = options.emit;
  return (pi) => {
    emit("pi/extension-adapted", {
      id: spec.id,
      capability: adapter.capability,
      owner: adapter.owner,
      reason: adapter.passthrough
        ? "App retains the canonical capability backend as a fallback for the passthrough Pi package"
        : "App keeps one canonical capability backend instead of loading a duplicate Pi backend",
      commands: adapter.commands.map((command) => command.name),
      tools: (adapter.tools ?? []).map((tool) => tool.name),
      passthrough: adapter.passthrough === true,
    });

    const slashSessionMetadata = {
      setPinned: (id: string, pinned: boolean) => setSessionPinned(id, pinned),
      setArchived: (id: string, archived: boolean) => setSessionArchived(id, archived),
    };
    const api = pi as unknown as {
      registerCommand?: (
        name: string,
        options: {
          description?: string;
          argumentHint?: string;
          handler: (args: string, ctx: CompatibilityCommandContext & { ui: { notify: (message: string, level?: "info" | "warning" | "error") => void } }) => Promise<void>;
        },
      ) => void;
    };
    const resolveService = () => {
      const resolve = options.resolveService;
      if (!resolve) return undefined;
      const byKey = resolve(adapter.serviceKey);
      const byOwner = byKey ?? resolve(adapter.owner as ServiceKey);
      return byKey ?? byOwner;
    };

    const toolSourceCommand = adapter.commands.find((command) => typeof command.invokeInvocation === "function");
    const describeSourceCommand = adapter.commands.find((command) => typeof command.describeInvocation === "function");
    for (const tool of adapter.tools ?? []) {
      if (toolSourceCommand?.invokeInvocation) {
        registerAdapterTool(
          pi,
          { ...tool, describeInvocation: tool.describeInvocation ?? describeSourceCommand?.describeInvocation },
          { invokeInvocation: toolSourceCommand.invokeInvocation, resolveService },
        );
        continue;
      }
      const describe = tool.describeInvocation ?? describeSourceCommand?.describeInvocation;
      if (!describe) {
        emit("pi/extension-tool-describe-missing", {
          id: spec.id,
          capability: adapter.capability,
          tool: tool.name,
        });
        continue;
      }
      registerDescribeFallbackTool(pi, { ...tool, describeInvocation: describe, resolveService });
    }
    if (typeof api.registerCommand !== "function") return;
    for (const command of adapter.commands) {
      api.registerCommand(command.name, {
        description: command.description,
        ...(command.argumentHint ? { argumentHint: command.argumentHint } : {}),
        handler: async (args, ctx) => {
          let summary: string;
          try {
            const resolved = resolveService();
            summary = resolved && command.invokeInvocation
              ? await command.invokeInvocation(resolved, args, { ...ctx, sessionMetadata: ctx.sessionMetadata ?? slashSessionMetadata }) ?? await command.describeInvocation(resolved, args)
              : await command.describeInvocation(resolved, args);
          } catch (error) {
            summary = `App adapter /${command.name} failed: ${error instanceof Error ? error.message : String(error)}`;
          }
          ctx.ui.notify(summary, "info");
        },
      });
    }
  };
}
