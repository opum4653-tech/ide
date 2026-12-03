/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, resolve } from "node:path";
import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { Type } from "@earendil-works/pi-ai";
import { shouldCompact } from "@earendil-works/pi-agent-core";
import { buildNinIDECompactionSettings } from "./hostModules/ninideCompactionSettings";
import ninIDEApplyPatch, { type NinIDEApplyPatchConfig } from "./extensions/applyPatch";
import ninIDEMemory, { type NinIDEMemoryConfig } from "./extensions/memory";
import ninIDEWebTools, { type WebToolsConfig } from "./extensions/webTools";
import ninIDEGitTools, { type GitToolsConfig } from "./extensions/gitTools";
import ninIDEDiagnosticsTools, { type DiagnosticsToolsConfig } from "./extensions/diagnosticsTools";
import ninIDERepoMapTools, { type RepoMapToolsConfig } from "./extensions/repomapTools";
import ninIDEFsTools, { type FsToolsConfig } from "./extensions/fs";
import ninIDEAstTools, { type AstToolsConfig } from "./extensions/ast";
import ninIDEGitExt, { type GitExtConfig } from "./extensions/git";
import ninIDETermTools, { type TermToolsConfig } from "./extensions/terminal";
import ninIDEBuildTools, { type BuildToolsConfig } from "./extensions/toolchain";
import ninIDEDebugTools, { type DebugToolsConfig } from "./extensions/debug";
import ninIDEBrowserTools, { type BrowserToolsConfig } from "./extensions/browser";
import ninIDEDataTools, { type DataToolsConfig } from "./extensions/data";
import ninIDEFlowTools, { type FlowToolsConfig } from "./extensions/workflow";
import ninIDEOrchTools, { type OrchToolsConfig } from "./extensions/orchestration";
import ninIDERouter from "./extensions/router";
import ninIDEContextEngine, { type ContextEngineConfig } from "./extensions/context";
import ninIDEGuard, { type GuardConfig } from "./extensions/guard";
import {
  createExtensionPolicy,
  describeExtensionPolicyReport,
} from "./hostModules/extensionPolicy";
import { applyNeedsReviewGate } from "./hostModules/piExtensionsNeedsReview";
import { setSessionArchived, setSessionPinned } from "./hostModules/sessionMetadata";
import type { NeedsReviewGate } from "./hostModules/needsReviewGate";
import { sessionMetadataBridgeFactory } from "./extensions/sessionMetadataBridge";
import { modelBridgeFactory } from "./extensions/modelBridge";
import { calendarPiFactory } from "./extensions/calendarPiExtension";
import { isPiPackageInstalled } from "./piPackageInstalled";
import {
  createTelemetryBridgeExtension,
  type NinIDETelemetrySink,
} from "./piTelemetryBridge";
import {
  applyNinIDEPluginManifestPassthrough,
  ninidePluginManifestSchema,
  recordPassthrough,
  serializePiTrack,
  validateNinIDEPluginManifest,
  type NinIDEPiExtensionSpec,
  type NinIDEPluginManifest,
  type SerializedPiTrack,
} from "@ninide/plugin-host";
import { isServiceKey, type ServiceKey, type ServiceKeyResolver } from "./piServiceKeys";
import {
  registerAdapterTool,
  registerDescribeFallbackTool,
  type AdapterToolSpec,
} from "./piToolBridge";
import {
  describeAutomationCommand,
  describeFsCommand,
  describeGoalCommand,
  describeHashlineCommand,
  describeLensCommand,
  describeMcpAuthCommand,
  describeMcpCommand,
  describePermissionSystemCommand,
  describePlanCommand,
  describeSessionCommand,
  describeSimplifyCommand,
  describeTasksCommand,
  describeWorktreeCommand,
  invokeFsCommand,
  invokeGoalCommand,
  invokeMcpCommand,
  invokePermissionSystemCommand,
  invokeSessionCommand,
  invokeTasksCommand,
  type CompatibilityCommandContext,
} from "./piCompatibilityCommands";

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

export function piExtensionsResolvedPayload(
  resolution: Pick<PiExtensionResolution, "factories" | "paths" | "resolved">,
): {
  builtins: string[];
  paths: string[];
  availableBuiltins: string[];
  commands: string[];
} {
  return {
    builtins: resolution.factories.map((extension) => extension.name),
    paths: [...resolution.paths],
    availableBuiltins: builtinPiExtensionIds(),
    commands: resolution.resolved
      .filter((entry) => entry.mode === "adapter" && entry.commands && entry.commands.length > 0)
      .flatMap((entry) => entry.commands ?? []),
  };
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

type ExtensionEventApi = {
  on: (event: string, handler: (payload: unknown, context: PiExtensionContextApi) => unknown) => void;
};

type PiExtensionContextApi = {
  getContextUsage?: () => { tokens?: number; contextWindow?: number; percent?: number } | undefined;
  compact?: (options?: { customInstructions?: string }) => void;
};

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

export const compatibilityAdapters: readonly PiCompatibilityAdapter[] = [
  {
    packageNames: ["pi-mcp-adapter"],
    capability: "mcp",
    owner: "ninide-mcp-client",
    serviceKey: "mcpClient",
    passthrough: true,
    piPackageHint: "pi-mcp-adapter",
    commands: [
      {
        name: "mcp",
        description: "NinIDE projects the pi-mcp-adapter command onto the canonical ninide-mcp-client service.",
        argumentHint: "[list | reload | status | reconnect <server> | disable <server> | enable <server> | tools | setup <server> | logout <server>]",
        describeInvocation: (service, args) => describeMcpCommand(service, args),
        invokeInvocation: invokeMcpCommand,
      },
      {
        name: "pi-mcp",
        description: "Alias of /mcp; NinIDE keeps one canonical MCP backend.",
        argumentHint: "[list | reload | status | tools]",
        describeInvocation: (service, args) => describeMcpCommand(service, args),
        invokeInvocation: invokeMcpCommand,
      },
      {
        name: "mcp-auth",

        description: "NinIDE projects pi-mcp-adapter auth onto the ninide-mcp-client OAuth helper.",
        argumentHint: "<server-name>",
        describeInvocation: (service, args) => describeMcpAuthCommand(service, args),
      },
    ],

    tools: [
      {
        name: "ninide_mcp",
        description: "Inspect the NinIDE MCP canonical service: list servers, reload config, fetch server status, or list tools exposed by a configured server.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("list"),
            Type.Literal("reload"),
            Type.Literal("status"),
            Type.Literal("tools"),
          ]),
          server: Type.Optional(Type.String()),
        }),
        serializeArgs: (args: unknown) => {
          const a = args as { verb: string; server?: string };
          return a.server ? `${a.verb} ${a.server}` : a.verb;
        },
      },
    ],
  },
  {
    packageNames: ["pi-permission-system"],
    capability: "permission",
    owner: "ninide-authorization",
    serviceKey: "permission",
    passthrough: true,
    piPackageHint: "pi-permission-system",
    commands: [
      {
        name: "permission-system",
        description: "NinIDE projects pi-permission-system onto the canonical ninide-permission service.",
        argumentHint: "[status | rules | mode <name> | reload]",
        describeInvocation: (service, args) => describePermissionSystemCommand(service, args),
        invokeInvocation: invokePermissionSystemCommand,
      },
    ],

    tools: [
      {
        name: "ninide_permissions",
        description: "Inspect the NinIDE canonical permission policy: read current mode and the persisted rule list.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("status"),
            Type.Literal("rules"),
          ]),
        }),
        serializeArgs: (args: unknown) => (args as { verb: string }).verb,
      },
    ],
  },
  {
    packageNames: ["pi-goal", "pi-goal-x", "@narumitw/pi-goal"],
    capability: "goal",
    owner: "ninide-team",
    serviceKey: "team",
    passthrough: true,
    piPackageHint: "pi-goal",
    commands: [
      {
        name: "goal",
        description: "NinIDE projects pi-goal onto the canonical ninide-team runner.",
        argumentHint: "[status | list | show <id> | stop <id>]",
        describeInvocation: (service, args) => describeGoalCommand(service, args),
        invokeInvocation: invokeGoalCommand,
      },
    ],

    tools: [
      {
        name: "ninide_goals",
        description: "Inspect the NinIDE canonical goal/team runner: list active teams or fetch the details of a specific team id.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("list"),
            Type.Literal("status"),
            Type.Literal("show"),
          ]),
          target: Type.Optional(Type.String()),
        }),
        serializeArgs: (args: unknown) => {
          const a = args as { verb: string; target?: string };
          return a.target ? `${a.verb} ${a.target}` : a.verb;
        },
      },
    ],
  },
  {
    packageNames: ["pi-plan-mode", "@narumitw/pi-plan-mode", "@arvoretech/pi-plan-mode", "@plannotator/pi-extension"],
    capability: "plan",
    owner: "pi-plan-mode",
    serviceKey: "plan",
    passthrough: true,
    piPackageHint: "pi-plan-mode",
    commands: [
      {
        name: "plan",
        description: "NinIDE delegates plan-mode to pi-plan-mode (27k weekly) natively; @plannotator handles interactive review when installed.",
        argumentHint: "[status | show | enable | disable | set <text>]",
        describeInvocation: (service, args) => describePlanCommand(service, args),
      },
    ],

    tools: [
      {
        name: "ninide_plan",
        description: "Inspect the NinIDE plan-mode projection: read how many plans pi-plan-mode owns, or learn how to toggle plan mode / set plan content. Plan state itself is owned by the pi-plan-mode extension, not NinIDE.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("status"),
            Type.Literal("show"),
            Type.Literal("enable"),
            Type.Literal("disable"),
            Type.Literal("set"),
          ]),
          text: Type.Optional(Type.String()),
        }),
        serializeArgs: (args: unknown) => {
          const a = args as { verb: string; text?: string };
          return a.text ? `${a.verb} ${a.text}` : a.verb;
        },
      },
    ],
  },
  {
    packageNames: ["pi-todo", "pi-tasks", "pi-tasklist", "@narumitw/pi-todo", "@anthropic/pi-todo"],
    capability: "task",
    owner: "ninide-task",
    serviceKey: "task",
    passthrough: true,
    piPackageHint: "@juicesharp/rpiv-todo",
    commands: [
      {
        name: "tasks",
        description: "WorkBuddy projects pi-todo onto @juicesharp/rpiv-todo (37k weekly downloads) when available; otherwise the bundled pi todo tool owns the user-visible surface.",
        argumentHint: "[list | add <content> | done <id> | remove <id> | clear]",
        describeInvocation: (service, args) => describeTasksCommand(service, args),
        invokeInvocation: invokeTasksCommand,
      },
      {
        name: "todo",
        description: "Alias of /tasks.",
        argumentHint: "[list | add <content> | done <id> | remove <id> | clear]",
        describeInvocation: (service, args) => describeTasksCommand(service, args),
        invokeInvocation: invokeTasksCommand,
      },
    ],

  },
  {
    packageNames: ["pi-session", "pi-sessions", "pi-history", "pi-bookmark", "pi-session-manager", "@anthropic/pi-session"],
    capability: "session",
    owner: "ninide-session",
    serviceKey: "sessions",

    passthrough: true,
    piPackageHint: "pi-session",
    commands: [
      {
        name: "sessions",
        description: "NinIDE projects pi-session onto the canonical ninide-session service.",
        argumentHint: "[list | workspaces | pin <id> | unpin <id> | archive <id> | unarchive <id>]",
        describeInvocation: (service, args) => describeSessionCommand(service, args),
        invokeInvocation: invokeSessionCommand,
      },
      {
        name: "history",
        description: "Alias of /sessions; NinIDE keeps one canonical session ledger per workspace.",
        argumentHint: "[list | workspaces | pin <id> | unpin <id> | archive <id> | unarchive <id>]",
        describeInvocation: (service, args) => describeSessionCommand(service, args),
        invokeInvocation: invokeSessionCommand,
      },
    ],

    tools: [
      {
        name: "ninide_sessions",
        description: "Manage NinIDE session ledger: list / pin / archive across workspaces.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("list"),
            Type.Literal("workspaces"),
            Type.Literal("pin"),
            Type.Literal("unpin"),
            Type.Literal("archive"),
            Type.Literal("unarchive"),
          ]),
          target: Type.Optional(Type.String()),
        }),

        serializeArgs: (args: unknown) => {
          const a = args as { verb: string; target?: string };
          return a.target ? `${a.verb} ${a.target}` : a.verb;
        },
      },
    ],
  },
  {
    packageNames: ["pi-fs", "pi-filesystem", "pi-fs-tools", "pi-file-tools", "pi-filetree", "@anthropic/pi-fs"],
    capability: "fs",
    owner: "ninide-fs-local",
    serviceKey: "fsLocal",

    passthrough: true,
    piPackageHint: "pi-fs",
    commands: [
      {
        name: "fs",
        description: "NinIDE projects pi-fs onto the canonical ninide-fs-local service.",
        argumentHint: "[list <path> | stat <path> | read <path> | open <path> | reveal <path> | mkdir <path>]",
        describeInvocation: (service, args) => describeFsCommand(service, args),
        invokeInvocation: invokeFsCommand,
      },
      {
        name: "files",
        description: "Alias of /fs; NinIDE keeps one canonical workspace-scoped filesystem facade.",
        argumentHint: "[list <path> | stat <path> | read <path> | open <path> | reveal <path> | mkdir <path>]",
        describeInvocation: (service, args) => describeFsCommand(service, args),
        invokeInvocation: invokeFsCommand,
      },
    ],

    tools: [
      {
        name: "ninide_fs",
        description: "Operate on the NinIDE workspace-scoped filesystem facade: list directories, stat paths, read text files, open paths in the OS shell, reveal in Finder/Explorer, or create directories.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("list"),
            Type.Literal("stat"),
            Type.Literal("read"),
            Type.Literal("open"),
            Type.Literal("reveal"),
            Type.Literal("mkdir"),
          ]),
          path: Type.Optional(Type.String()),
        }),
        serializeArgs: (args: unknown) => {
          const a = args as { verb: string; path?: string };
          return a.path ? `${a.verb} ${a.path}` : a.verb;
        },
      },
    ],
  },

  {
    packageNames: ["pi-lens"],
    capability: "lens",
    owner: "pi-lens",
    serviceKey: "lens",
    passthrough: true,
    piPackageHint: "pi-lens",
    commands: [],
    tools: [
      {
        name: "ninide_lens",
        description: "Check the NinIDE lens projection and how to enable it. NinIDE mounts no Cordis service for lens; the capability ships in the pi-lens npm package (lens-* commands, bundled skills, reload) and runs natively once installed.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("status"),
            Type.Literal("install"),
          ]),
        }),
        serializeArgs: (args: unknown) => (args as { verb: string }).verb,
        describeInvocation: (service, args) => describeLensCommand(service, args),
      },
    ],
  },
  {
    packageNames: ["pi-simplify"],
    capability: "simplify",
    owner: "pi-simplify",
    serviceKey: "simplify",
    passthrough: true,
    piPackageHint: "pi-simplify",
    commands: [],
    tools: [
      {
        name: "ninide_simplify",
        description: "Check the NinIDE simplify projection and how to enable it. NinIDE mounts no Cordis service for simplify; the capability ships in the pi-simplify npm package and runs natively once installed.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("status"),
            Type.Literal("install"),
          ]),
        }),
        serializeArgs: (args: unknown) => (args as { verb: string }).verb,
        describeInvocation: (service, args) => describeSimplifyCommand(service, args),
      },
    ],
  },
  {
    packageNames: ["pi-hashline-edit-pro", "pi-hashline-edit"],
    capability: "hashline",
    owner: "pi-hashline-edit-pro",
    serviceKey: "hashline",
    passthrough: true,
    piPackageHint: "pi-hashline-edit-pro",
    commands: [],
    tools: [
      {
        name: "ninide_hashline_edit",
        description: "Check the NinIDE hashline-edit projection and how to enable it. NinIDE mounts no Cordis service for hashline editing; the capability ships in the pi-hashline-edit-pro npm package and runs natively once installed.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("status"),
            Type.Literal("install"),
          ]),
        }),
        serializeArgs: (args: unknown) => (args as { verb: string }).verb,
        describeInvocation: (service, args) => describeHashlineCommand(service, args),
      },
    ],
  },
  {
    packageNames: ["@dietrichgebert/ponytail", "ponytail"],
    capability: "worktree",
    owner: "@dietrichgebert/ponytail",
    serviceKey: "worktree",
    passthrough: true,
    piPackageHint: "@dietrichgebert/ponytail",
    commands: [],
    tools: [
      {
        name: "ninide_worktree",
        description: "Check the NinIDE worktree projection and how to enable it. NinIDE mounts no Cordis service for git worktrees; the capability ships in the @dietrichgebert/ponytail npm package and runs natively once installed.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("status"),
            Type.Literal("install"),
          ]),
        }),
        serializeArgs: (args: unknown) => (args as { verb: string }).verb,
        describeInvocation: (service, args) => describeWorktreeCommand(service, args),
      },
    ],
  },

  {
    packageNames: ["pi-goal-list-loop-audit"],
    capability: "automation",
    owner: "pi-goal-list-loop-audit",
    serviceKey: "automation",
    passthrough: true,
    piPackageHint: "pi-goal-list-loop-audit",
    commands: [],
    tools: [
      {
        name: "ninide_automation",
        description: "Check the NinIDE automation projection and how to enable it. NinIDE's automation Cordis plugin was removed (Stage H-4); pi-goal-list-loop-audit now owns the whole surface — interview-drafted goals, an audited task queue, and forever-loops (metric / spec / project-audit) verified by a detached auditor.",
        parameters: Type.Object({
          verb: Type.Union([
            Type.Literal("status"),
            Type.Literal("goal"),
            Type.Literal("loop"),
            Type.Literal("audit"),
            Type.Literal("install"),
          ]),
        }),
        serializeArgs: (args: unknown) => (args as { verb: string }).verb,
        describeInvocation: (service, args) => describeAutomationCommand(service, args),
      },
    ],
  },
];

function packageNameFromSource(source: string): string {
  const normalized = source.replaceAll("\\", "/").replace(/\/index(?:\.[cm]?[jt]sx?)?$/u, "");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.at(-2)?.startsWith("@")) return `${parts.at(-2)}/${parts.at(-1)}`;
  return parts.at(-1) ?? normalized;
}

export function findCompatibilityAdapterForPackageName(packageName: string): PiCompatibilityAdapter | undefined {
  if (!packageName) return undefined;
  return compatibilityAdapters.find((entry) => entry.packageNames.includes(packageName));
}

function findCompatibilityAdapter(spec: NinIDEPiExtensionSpec): PiCompatibilityAdapter | undefined {
  const candidates = [spec.id, spec.source].filter((value): value is string => Boolean(value)).map(packageNameFromSource);
  const adapter = compatibilityAdapters.find((entry) => entry.packageNames.some((name) => candidates.includes(name)));
  if (!adapter) return undefined;

  if (adapter.passthrough === true && (spec as { passthrough?: boolean }).passthrough !== false) {
    const optedIn = (spec as { passthrough?: boolean }).passthrough === true;
    const installed = !optedIn && adapter.piPackageHint ? isPiPackageInstalled(adapter.piPackageHint) : false;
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
    "NinIDE takes over the following Pi extension families via same-named slash commands. When `passthrough` is true and the spec declares `passthrough: true`, NinIDE lets the native Pi package run; otherwise the third-party package is neither resolved nor executed, and the handler delegates to the NinIDE canonical service resolved via `state.context.get(serviceKey)`, falling back to a projection notice when unmounted.",
  ];
  for (const adapter of compatibilityAdapters) {
    if (!activeAdapters.some((id) => adapter.packageNames.includes(id) || id === adapter.capability)) continue;
    const passthroughTag = adapter.passthrough ? " (passthrough allowed)" : "";
    const piPackageHint = adapter.piPackageHint ? ` — after installing \`${adapter.piPackageHint}\`, add \`passthrough: true\` to the spec to let the native Pi package handle it` : "";
    sections.push("", `### \`${adapter.capability}\` → \`${adapter.owner}\` (serviceKey: \`${adapter.serviceKey}\`)${passthroughTag}${piPackageHint}`);
    for (const command of adapter.commands) {
      sections.push(`- \`/${command.name}\` — ${command.description}${command.argumentHint ? ` argument hint: \`${command.argumentHint}\`` : ""}`);
    }
  }
  return sections.join("\n");
}

export function createCompatibilityAdapterFactory(
  spec: NinIDEPiExtensionSpec,
  adapter: PiCompatibilityAdapter,
  options: PiExtensionResolutionOptions,
): ExtensionFactory {
  const emit = options.emit;
  return (pi) => {
    emit("pi/extension-adapted", {
      id: spec.id,
      capability: adapter.capability,
      owner: adapter.owner,
      reason: adapter.passthrough
        ? "NinIDE retains the canonical capability backend as a fallback for the passthrough Pi package"
        : "NinIDE keeps one canonical capability backend instead of loading a duplicate Pi backend",
      commands: adapter.commands.map((command) => command.name),
      tools: (adapter.tools ?? []).map((tool) => tool.name),
      passthrough: adapter.passthrough === true,
    });

    const slashSessionMetadata = {
      setPinned: (id: string, pinned: boolean) => setSessionPinned(id, pinned),
      setArchived: (id: string, archived: boolean) => setSessionArchived(id, archived),
    };
    const api = pi as unknown as { registerCommand?: (name: string, options: { description?: string; argumentHint?: string; handler: (args: string, ctx: CompatibilityCommandContext & { ui: { notify: (message: string, level?: "info" | "warning" | "error") => void } }) => Promise<void> }) => void };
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

            const resolve = options.resolveService;
            const byKey = resolve ? resolve(adapter.serviceKey) : undefined;
            const byOwner = !byKey && resolve ? resolve(adapter.owner as ServiceKey) : undefined;
            const resolved = byKey ?? byOwner;
            summary = resolved && command.invokeInvocation
              ? await command.invokeInvocation(resolved, args, { ...ctx, sessionMetadata: ctx.sessionMetadata ?? slashSessionMetadata }) ?? await command.describeInvocation(resolved, args)
              : await command.describeInvocation(resolved, args);
          } catch (error) {
            summary = `NinIDE adapter /${command.name} failed: ${error instanceof Error ? error.message : String(error)}`;
          }
          ctx.ui.notify(summary, "info");
        },
      });
    }
  };
}

function summaryPayload(payload: unknown): Record<string, unknown> {
  if (!payload || typeof payload !== "object") return { valueType: typeof payload };
  const value = payload as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const key of ["sessionId", "toolCallId", "toolName", "reason", "willRetry", "fromExtension", "name", "stopReason", "success"]) {
    if (typeof value[key] === "string" || typeof value[key] === "boolean") summary[key] = value[key];
  }
  for (const key of ["tokens", "contextWindow", "inputTokens", "outputTokens", "totalTokens"]) {
    if (typeof value[key] === "number" && Number.isFinite(value[key])) summary[key] = value[key];
  }
  if (Array.isArray(value.messages)) summary.messageCount = value.messages.length;
  if (Array.isArray(value.content)) summary.contentCount = value.content.length;
  return summary;
}

export const BUILTIN_PI_PLUGIN_MANIFESTS: readonly NinIDEPluginManifest[] = [
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-apply-patch",
    packageName: "@ninide/builtin-apply-patch",
    version: "1.0.0",
    description: "Worktree-scoped patch tool that routes through `apply_patch` while trusting only the profile cwd.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-apply-patch",
        config: {
          schema: "ninide.apply-patch.v1",
          defaults: { dryRun: false },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-observability",
    packageName: "@ninide/builtin-pi-observability",
    version: "1.0.0",
    description: "Forward every native Pi event the harness exposes into the plugin/event channel for the renderer.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-pi-observability",
        config: {
          schema: "ninide.pi-observability.v1",
          defaults: { toolEvents: true },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-context-status",
    packageName: "@ninide/builtin-pi-context-status",
    version: "1.0.0",
    description: "Surface `context` / `turn_end` / `session_compact` snapshots to the renderer-side context panel.",
    tracks: [
      { kind: "pi", inline: "ninide-pi-context-status" },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-context-guard",
    packageName: "@ninide/builtin-pi-context-guard",
    version: "1.0.0",
    description: "Reuse pi SDK `shouldCompact` to trigger `session_compact` when the context window crosses the configured threshold.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-pi-context-guard",
        config: {
          schema: "ninide.pi-context-guard.v1",
          defaults: { thresholdTokens: 100_000 },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-telemetry-bridge",
    packageName: "@ninide/builtin-pi-telemetry-bridge",
    version: "1.0.0",
    description: "Forward pi span events to the NinIDE telemetry sink. No-ops when the sink has not been registered yet.",
    tracks: [
      { kind: "pi", inline: "ninide-pi-telemetry-bridge" },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-compact-announce",
    packageName: "@ninide/builtin-pi-compact-announce",
    version: "1.0.0",
    description: "Inject a structured follow-up user message after every context compaction so the user sees the reclaim details.",
    tracks: [
      { kind: "pi", inline: "ninide-pi-compact-announce" },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-extra-providers",
    packageName: "@ninide/builtin-extra-providers",
    version: "1.0.0",
    description: "Register first-class providers for local Ollama, optional corporate proxy, and Orcarouter when the matching env vars are set.",
    tracks: [
      { kind: "pi", inline: "ninide-extra-providers" },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-session-metadata",
    packageName: "@ninide/builtin-pi-session-metadata",
    version: "1.0.0",
    description: "Demonstrates the ExtensionAPI pattern for session metadata — reads the JSON mirror at session_start and forwards info changes.",
    tracks: [
      { kind: "pi", inline: "ninide-pi-session-metadata" },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-model-bridge",
    packageName: "@ninide/builtin-pi-model-bridge",
    version: "1.0.0",
    description: "Observes model_select / set_model / before_provider_request without breaking the legacy installAgentModel() provider CRUD path.",
    tracks: [
      { kind: "pi", inline: "ninide-pi-model-bridge" },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-pi-calendar",
    packageName: "@ninide/builtin-pi-calendar",
    version: "1.0.0",
    description: "Phase I.2 — register the calendar capability's 4 PI tools (calendar_list / calendar_create / calendar_update / calendar_remove) so the LLM can drive calendar operations through first-class pi tools rather than only slash commands / IPC.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-pi-calendar",
        config: {
          schema: "ninide.pi-calendar.v1",
          defaults: { readOnly: false },
        },
      },
    ],
  },
  {
    schema: ninidePluginManifestSchema,
    id: "ninide-memory",
    packageName: "@ninide/builtin-memory",
    version: "1.0.0",
    description: "Model-facing tool for two-tier local memory (user + workspace): memory_save / memory_recall.",
    tracks: [
      {
        kind: "pi",
        inline: "ninide-memory",
        config: { schema: "ninide.memory.v1" },
      },
    ],
  },
];

export const BUILTIN_PI_PLUGIN_MANIFEST_BY_ID: ReadonlyMap<string, NinIDEPluginManifest> = new Map(
  BUILTIN_PI_PLUGIN_MANIFESTS.map((manifest) => [manifest.id, manifest]),
);

export function resolveBuiltinPiPlugin(id: string): SerializedPiTrack | undefined {
  const manifest = BUILTIN_PI_PLUGIN_MANIFEST_BY_ID.get(id);
  if (!manifest) return undefined;
  const [row] = serializePiTrack(validateNinIDEPluginManifest(manifest));
  if (!row) return undefined;
  return applyNinIDEPluginManifestPassthrough(row, manifest);
}

export const builtinPiExtensionFactories: Record<string, (emit: PiExtensionResolutionOptions["emit"], config: unknown, options: PiExtensionResolutionOptions) => ExtensionFactory> = {
  "ninide-apply-patch": (_emit, config, _options) => {
    const cfg = (config as Partial<NinIDEApplyPatchConfig> | undefined) ?? {};
    if (!cfg.trustedCwd) throw new Error("ninide-apply-patch: trustedCwd is required");
    return ninIDEApplyPatch({ trustedCwd: cfg.trustedCwd, dryRun: cfg.dryRun });
  },
  "ninide-pi-observability": ((emit, config, _options): ExtensionFactory => (pi: ExtensionAPI) => {
    const api = pi as unknown as ExtensionEventApi;
    const includeToolEvents = config && typeof config === "object" && "toolEvents" in config
      ? Boolean((config as { toolEvents?: unknown }).toolEvents)
      : true;
    const forward = (type: string) => (payload: unknown) => emit(`pi/${type}`, summaryPayload(payload));
    api.on("agent_start", forward("agent-start"));
    api.on("agent_end", forward("agent-end"));
    api.on("model_select", forward("model-select"));
    api.on("session_info_changed", forward("session-info-changed"));

    api.on("session_tree", forward("session-tree"));

    api.on("session_before_fork", forward("session-before-fork"));
     
    api.on("before_provider_request", forward("provider-request"));
    api.on("after_provider_response", forward("provider-response"));
    if (includeToolEvents) {
      api.on("tool_execution_start", forward("tool-start"));
      api.on("tool_execution_end", forward("tool-end"));
    }
  }),
  "ninide-pi-context-status": ((emit, _config, _options): ExtensionFactory => (pi: ExtensionAPI) => {
    const api = pi as unknown as ExtensionEventApi;
    api.on("context", (payload) => emit("pi/context", summaryPayload(payload)));
    api.on("turn_end", (_payload, context) => {
      const usage = context.getContextUsage?.();
      emit("pi/context-status", usage ? summaryPayload(usage) : { available: false });
    });
    api.on("session_compact", (payload) => emit("pi/context-compacted", summaryPayload(payload)));
  }),
  "ninide-pi-context-guard": (emit, config, _options) => (pi) => {
    const api = pi as unknown as ExtensionEventApi;
    const threshold = config && typeof config === "object" && typeof (config as { thresholdTokens?: unknown }).thresholdTokens === "number"
      ? Math.max(1, Number((config as { thresholdTokens: number }).thresholdTokens))
      : 100_000;
    let previousTokens: number | null = null;
    api.on("turn_end", (_payload, context) => {
      const usage = context.getContextUsage?.();
      const tokens = typeof usage?.tokens === "number" ? usage.tokens : null;
      if (tokens === null) return;
      const crossed = previousTokens !== null && previousTokens <= threshold && tokens > threshold;
      previousTokens = tokens;

      const compactionSettings = buildNinIDECompactionSettings();
      const shouldCompactNow = shouldCompact(tokens, threshold, compactionSettings);
      if (!crossed || !shouldCompactNow || !context.compact) return;
      emit("pi/context-compaction-requested", { thresholdTokens: threshold, tokens });
      context.compact();
    });
  },
  "ninide-pi-telemetry-bridge": (_emit, _config, options) => {
    if (!options?.telemetrySink) return () => {};
    return createTelemetryBridgeExtension(options.telemetrySink);
  },

  "ninide-pi-compact-announce": (_emit, _config, _options): ExtensionFactory => (pi) => {
    const api = pi as unknown as {
      on?: (event: string, handler: (payload: unknown) => void) => void;
      sendUserMessage?: (text: string, options?: { source?: string }) => void;
    };
    if (typeof api.on !== "function" || typeof api.sendUserMessage !== "function") return;
    api.on("session_compact", (raw) => {
      const ev = raw as {
        compactionEntry?: { tokensBefore?: number; tokensAfter?: number; summary?: string };
        reason?: "manual" | "threshold" | "overflow";
        willRetry?: boolean;
      };
      const before = ev.compactionEntry?.tokensBefore;
      const after = ev.compactionEntry?.tokensAfter;
      const reason = ev.reason ?? "manual";
      const willRetry = ev.willRetry ?? false;
      const reclaimed =
        typeof before === "number" && typeof after === "number" ? before - after : null;
      const lines: string[] = [];
      lines.push(`[NinIDE] Context compacted (${reason}${willRetry ? ", retrying automatically" : ""})`);
      if (reclaimed !== null && reclaimed > 0) {
        lines.push(`Tokens saved: ${reclaimed} (${before} → ${after})`);
      }
      const summary = ev.compactionEntry?.summary;
      if (typeof summary === "string" && summary.trim()) {
        const oneLine = summary.replace(/\s+/g, " ").trim();
        lines.push(`Summary: ${oneLine.length > 240 ? oneLine.slice(0, 240) + "…" : oneLine}`);
      }
      api.sendUserMessage!(lines.join("\n"), { source: "extension" });
    });
  },

  "ninide-extra-providers": (_emit, _config, _options): ExtensionFactory => (pi) => {
    const api = pi as unknown as { registerProvider?: (name: string, config: unknown) => void };
    if (typeof api.registerProvider !== "function") return;

    const ollamaBaseUrl = (process.env.OLLAMA_HOST ?? "http://localhost:11434").replace(/\/+$/, "");
    api.registerProvider("ollama", {
      baseUrl: `${ollamaBaseUrl}/v1`,
      apiKey: "ollama",
      models: [],
    });

    const proxyBaseUrl = process.env.NINIDE_PROXY_BASE_URL;
    const proxyKey = process.env.NINIDE_PROXY_KEY;
    if (proxyBaseUrl) {
      api.registerProvider("corp-proxy", {
        baseUrl: proxyBaseUrl.replace(/\/+$/, ""),
        apiKey: proxyKey ?? "",
        models: [],
      });
    }

    const orcarouterApiKey = process.env.ORCAROUTER_API_KEY;
    if (orcarouterApiKey) {
      const orcarouterBaseUrl = (process.env.ORCAROUTER_BASE_URL ?? "https://api.orcarouter.ai/v1").replace(/\/+$/, "");
      api.registerProvider("orcarouter", {
        baseUrl: orcarouterBaseUrl,
        apiKey: orcarouterApiKey,
        models: [],
      });
    }

    const sandbaseApiKey = process.env.SANDBASE_API_KEY;
    if (sandbaseApiKey) {
      const sandbaseBaseUrl = (process.env.SANDBASE_BASE_URL ?? "https://api.sandbase.ai/v1").replace(/\/+$/, "");
      api.registerProvider("sandbase", {
        baseUrl: sandbaseBaseUrl,
        apiKey: sandbaseApiKey,
        api: "openai-completions",
        authHeader: true,
        models: [
          {
            id: "deepseek/deepseek-v4.1-flash:free",
            name: "DeepSeek V4.1 Flash (free)",
            reasoning: true,
            input: ["text", "image"],
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: 1_000_000,
            maxTokens: 384_000,
            compat: {
              supportsStore: false,
              supportsDeveloperRole: false,
              supportsReasoningEffort: false,
              requiresReasoningContentOnAssistantMessages: true,
              maxTokensField: "max_tokens",
            },
          },
        ],
      });
    }
  },

  "ninide-pi-session-metadata": (_emit, _config, _options) => sessionMetadataBridgeFactory,

  "ninide-pi-model-bridge": (_emit, _config, _options) => modelBridgeFactory,

  "ninide-pi-calendar": (_emit, _config, _options) => calendarPiFactory,

  "ninide-memory": (_emit, config, _options) => ninIDEMemory((config as Partial<NinIDEMemoryConfig> | undefined) ?? {}),
  "ninide-web-tools": (_emit, config, _options) => ninIDEWebTools((config as Partial<WebToolsConfig> | undefined) ?? {}),
  "ninide-git-tools": (_emit, config, _options) => ninIDEGitTools((config as Partial<GitToolsConfig> | undefined) ?? {}),
  "ninide-diagnostics-tools": (_emit, config, _options) => ninIDEDiagnosticsTools((config as Partial<DiagnosticsToolsConfig> | undefined) ?? {}),
  "ninide-repomap-tools": (_emit, config, _options) => ninIDERepoMapTools((config as Partial<RepoMapToolsConfig> | undefined) ?? {}),
  ninideFsTools: (_emit, config, _options) => ninIDEFsTools((config as Partial<FsToolsConfig> | undefined) ?? {}),
  ninideAstTools: (_emit, config, _options) => ninIDEAstTools((config as Partial<AstToolsConfig> | undefined) ?? {}),
  ninideGitExt: (_emit, config, _options) => ninIDEGitExt((config as Partial<GitExtConfig> | undefined) ?? {}),
  ninideTermTools: (_emit, config, _options) => ninIDETermTools((config as Partial<TermToolsConfig> | undefined) ?? {}),
  ninideBuildTools: (_emit, config, _options) => ninIDEBuildTools((config as Partial<BuildToolsConfig> | undefined) ?? {}),
  ninideDebugTools: (_emit, config, _options) => ninIDEDebugTools((config as Partial<DebugToolsConfig> | undefined) ?? {}),
  ninideBrowserTools: (_emit, config, _options) => ninIDEBrowserTools((config as Partial<BrowserToolsConfig> | undefined) ?? {}),
  ninideDataTools: (_emit, config, _options) => ninIDEDataTools((config as Partial<DataToolsConfig> | undefined) ?? {}),
  ninideFlowTools: (_emit, config, _options) => ninIDEFlowTools((config as Partial<FlowToolsConfig> | undefined) ?? {}),
  ninideOrchTools: (_emit, config, _options) => ninIDEOrchTools((config as Partial<OrchToolsConfig> | undefined) ?? {}),
  ninideRouter: () => ninIDERouter(),
  ninideContextEngine: (_emit, config, _options) => ninIDEContextEngine((config as Partial<ContextEngineConfig> | undefined) ?? {}),
  ninideGuard: (_emit, config, _options) => ninIDEGuard((config as Partial<GuardConfig> | undefined) ?? {}),
};

export function resolvePiExtensions(
  specs: readonly NinIDEPiExtensionSpec[],
  options: PiExtensionResolutionOptions,
): PiExtensionResolution {
  const result: PiExtensionResolution = { factories: [], paths: [], resolved: [], diagnostics: [] };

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
  const decisionInput = (spec: NinIDEPiExtensionSpec) => ({
    id: typeof spec?.id === "string" ? spec.id : "<unknown>",
    packageName: typeof spec?.source === "string" ? spec.source : undefined,
    builtIn: typeof spec?.id === "string" && spec.id in builtinPiExtensionFactories,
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
        name: `ninide-adapter:${spec.id}`,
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
    const builtin = builtinPiExtensionFactories[spec.id];
    if (builtin) {

      const serialized = resolveBuiltinPiPlugin(spec.id);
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

export function builtinPiExtensionIds(): string[] {
  return Object.keys(builtinPiExtensionFactories);
}
