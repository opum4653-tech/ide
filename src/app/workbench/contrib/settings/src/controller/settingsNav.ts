/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Bot, Code2, Cpu, GitBranch, Globe, Info, Keyboard, Mic, Settings, type LucideIcon } from "lucide-react";
import { APP_BRAND_NAME } from "@app/platform/app-version";

export type SettingsTabId =
  | "general"
  | "shortcuts"
  | "model"
  | "agents"
  | "code"
  | "git"
  | "browser"
  | "voice"
  | "about";

export type SectionId =
  | SettingsTabId
  | "personalize"
  | "shortcuts"
  | "data"
  | "privacy"
  | "notifications"
  | "linking"
  | "members"
  | "policy"
  | "resources"
  | "sessions"
  | "introspect"
  | "health"
  | "billing"
  | "pricing"
  | "reconciliation"
  | "wallet"
  | "webhooks"
  | "agent-settings"
  | "assistant"
  | "agent-mail"
  | "security"
  | "audit"
  | "diagnostics"
  | "microkernel"
  | "plugins"
  | "app-plugin"
  | "help";

export type AgentsSubTab = "capabilities" | "plugins" | "audit" | "diagnostics";

export interface SettingsNavItem {
  id: SettingsTabId;
  label: string;
  icon: LucideIcon;
  testId: string;
}

export interface SettingsSearchEntry {
  id: string;
  title: string;
  description: string;
  keywords: string;
  tab: SettingsTabId;
  subTab?: AgentsSubTab;
}

export const SETTINGS_PRIMARY_TABS: SettingsNavItem[] = [
  { id: "general", label: "General", icon: Settings, testId: "settings-nav-general" },
  { id: "shortcuts", label: "Keyboard Shortcuts", icon: Keyboard, testId: "settings-nav-shortcuts" },
  { id: "model", label: "Models", icon: Cpu, testId: "settings-nav-model" },
  { id: "agents", label: "Agents", icon: Bot, testId: "settings-nav-agents" },
  { id: "code", label: "Code Intelligence", icon: Code2, testId: "settings-nav-code" },
  { id: "git", label: "Source Control", icon: GitBranch, testId: "settings-nav-git" },
  { id: "browser", label: "Browser & Network", icon: Globe, testId: "settings-nav-browser" },
  { id: "voice", label: "Voice & Chimes", icon: Mic, testId: "settings-nav-voice" },
];

export const SETTINGS_ABOUT_TAB: SettingsNavItem = {
  id: "about",
  label: `About ${APP_BRAND_NAME}`,
  icon: Info,
  testId: "settings-nav-about",
};

export function resolveSettingsTab(section?: string): SettingsTabId {
  switch (section) {
    case "model":
      return "model";
    case "code":
      return "code";
    case "git":
      return "git";
    case "browser":
      return "browser";
    case "voice":
      return "voice";
    case "agents":
    case "agent-settings":
    case "assistant":
    case "agent-mail":
    case "security":
    case "audit":
    case "diagnostics":
    case "microkernel":
    case "resources":
    case "plugins":
    case "app-plugin":
      return "agents";
    case "about":
    case "help":
      return "about";
    case "shortcuts":
      return "shortcuts";
    case "general":
    case "personalize":
    case "data":
    case "privacy":
    case "notifications":
    default:
      return "general";
  }
}

export function resolveAgentsSubTab(section?: string): AgentsSubTab {
  switch (section) {
    case "plugins":
    case "app-plugin":
    case "resources":
      return "plugins";
    case "audit":
    case "security":
      return "audit";
    case "diagnostics":
    case "microkernel":
      return "diagnostics";
    default:
      return "capabilities";
  }
}

export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  {
    id: "general-account-link",
    title: "Account & Plan Status",
    description: "View your signed-in workspace account, tenant plan, and credits.",
    keywords: "account profile plan tenant subscription",
    tab: "general",
  },
  {
    id: "general-theme",
    title: "Theme & Appearance",
    description: "Light, dark, or follow your operating system theme.",
    keywords: "theme dark light system colors customize",
    tab: "general",
  },
  {
    id: "general-language",
    title: "Language",
    description: "Select interface display language pack.",
    keywords: "language locale i18n english",
    tab: "general",
  },
  {
    id: "general-typography",
    title: "Font Size, Density & Reduce Motion",
    description: "Adjust interface text scale, spacing density, and animation behavior.",
    keywords: "font size density compact relaxed motion animation accessibility",
    tab: "general",
  },
  {
    id: "general-shortcuts",
    title: "Keyboard Shortcuts",
    description: "Inspect built-in keyboard bindings and reset custom overrides.",
    keywords: "keyboard shortcuts keybindings hotkeys",
    tab: "shortcuts",
  },
  {
    id: "general-reset-dialogs",
    title: "Reset Don't Ask Again Dialogs",
    description: "Restore confirmation warnings and onboarding tips you previously hid.",
    keywords: "reset warnings dialogs prompts confirmation dont ask again",
    tab: "general",
  },
  {
    id: "general-data-backup",
    title: "Data Directory, Backup & Restore",
    description: "Manage local storage paths, create backups, or clear session cache.",
    keywords: "data directory backup restore cache storage sqlite pi",
    tab: "general",
  },
  {
    id: "general-layout",
    title: "Conversation Density",
    description: "Adjust how much detail Agent tool calls display inside turns.",
    keywords: "conversation density compact default detailed tool calls",
    tab: "general",
  },
  {
    id: "general-reload",
    title: "Runtime Hot-Reload",
    description: "Reload live MCP, skills, and model registries without restarting.",
    keywords: "reload mcp skills models privacy local",
    tab: "general",
  },
  {
    id: "models-server",
    title: "Server-Managed Catalog & Sync",
    description: "Synchronize authorized enterprise and server-managed models.",
    keywords: "server catalog sync models gateway",
    tab: "model",
  },
  {
    id: "models-defaults",
    title: "Default Session Model & Reasoning",
    description: "Set the default model and initial autonomy options for new sessions.",
    keywords: "default model reasoning thinking session routing",
    tab: "model",
  },
  {
    id: "models-byok",
    title: "API Keys & Cloud Providers",
    description: "Configure OpenAI, Anthropic, Google Gemini, Azure OpenAI, AWS Bedrock, Vertex AI, Ollama, or custom endpoints.",
    keywords: "api key byok provider openai anthropic deepseek google azure bedrock vertex ollama custom",
    tab: "model",
  },
  {
    id: "agents-worktrees",
    title: "Worktree Cleanup & Managed Worktrees",
    description: "Configure max retained worktrees, disk GB limits, and auto-prune settings.",
    keywords: "worktrees git swarm cleanup prune size limit",
    tab: "agents",
    subTab: "capabilities",
  },
  {
    id: "code-tab-ignore",
    title: `${APP_BRAND_NAME} Tab, Ripgrep Indexing & Ignore Firewall`,
    description: "Manage Tab autocomplete, .appignore rules, symlink search, and secret regex scrubbing.",
    keywords: "tab autocomplete index grep appignore cursorignore symlink secret shield",
    tab: "code",
  },
  {
    id: "source-control-review",
    title: "Source Control, Agent Review & Branches",
    description: "Set review provider, commit/PR attribution, branch prefixes, and main-branch guards.",
    keywords: "git pull request review attribution commit branch prefix force push",
    tab: "git",
  },
  {
    id: "browser-network-diag",
    title: "Browser Automation, Proxy & Network Diagnostics",
    description: "Control browser automation safety, HTTP/2 mode, proxy URL, required domains, and DNS probes.",
    keywords: "browser protection localhost network http2 proxy diagnostics required domains",
    tab: "browser",
  },
  {
    id: "voice-chimes-speech",
    title: "Voice Dictation, Auto-Read & Status Chimes",
    description: "Select speech language, microphone, submit keywords, TTS voice, and synthesized audio chimes.",
    keywords: "voice speech recognition dictation tts auto read microphone submit keywords chimes sound",
    tab: "voice",
  },
  {
    id: "agents-scope",
    title: "Execution Scope & Tool Approvals",
    description: "Switch Full Access or Ask mode and configure default permission prompts.",
    keywords: "execution scope full access ask permissions always allow approval",
    tab: "agents",
    subTab: "capabilities",
  },
  {
    id: "agents-subagents",
    title: "Built-in Autonomous Sub-Agents",
    description: "Overview of externalBrowser, chromeAgent, searchSubagent, and executionSubagent runtimes.",
    keywords: "subagents externalBrowser chromeAgent searchSubagent executionSubagent",
    tab: "agents",
    subTab: "capabilities",
  },
  {
    id: "agents-capabilities",
    title: "Skills, MCP Connectors & Commands",
    description: "Inspect loaded skills, connected MCP servers, slash commands, and assistants.",
    keywords: "skills mcp connectors slash commands assistants md",
    tab: "agents",
    subTab: "capabilities",
  },
  {
    id: "agents-plugins",
    title: "Plugins, Extensions & Resource Catalog",
    description: "Manage installed extensions, plugin slots, and enterprise resources.",
    keywords: "plugins extensions catalog slots",
    tab: "agents",
    subTab: "plugins",
  },
  {
    id: "agents-audit",
    title: "Security Rules & Audit Trail",
    description: "Inspect permission evaluation rules and agent security audit events.",
    keywords: "audit security rules deny allow history",
    tab: "agents",
    subTab: "audit",
  },
  {
    id: "agents-diagnostics",
    title: "Diagnostics & Microkernel Runtime",
    description: "Inspect runtime telemetry, slot registry health, and extension diagnostics.",
    keywords: "diagnostics microkernel slots runtime health",
    tab: "agents",
    subTab: "diagnostics",
  },
  {
    id: "about-version",
    title: `About ${APP_BRAND_NAME} & Software Updates`,
    description: `Version build info, automatic updates, onboarding tour, and support links.`,
    keywords: "about version update check install tour documentation help",
    tab: "about",
  },
];
