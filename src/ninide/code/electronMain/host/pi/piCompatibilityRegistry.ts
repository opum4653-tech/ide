/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Type } from "@earendil-works/pi-ai";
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
} from "./piCompatibilityCommands";
import type { PiCompatibilityAdapter } from "./piExtensionTypes";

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
          verb: Type.Union([Type.Literal("status"), Type.Literal("install")]),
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
          verb: Type.Union([Type.Literal("status"), Type.Literal("install")]),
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
          verb: Type.Union([Type.Literal("status"), Type.Literal("install")]),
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
          verb: Type.Union([Type.Literal("status"), Type.Literal("install")]),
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
