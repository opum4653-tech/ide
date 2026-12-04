/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Bot, Cpu, Info, Settings, User, type LucideIcon } from "lucide-react";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";

export type SettingsTabId =
  | "general"
  | "account"
  | "model"
  | "agents"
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
  | "ninide-plugin"
  | "help";

export type AccountSubTab = "billing" | "sessions" | "tenant" | "webhooks";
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
  subTab?: AccountSubTab | AgentsSubTab;
}

export const SETTINGS_PRIMARY_TABS: SettingsNavItem[] = [
  { id: "general", label: "General", icon: Settings, testId: "settings-nav-general" },
  { id: "account", label: "Account", icon: User, testId: "settings-nav-account" },
  { id: "model", label: "Models", icon: Cpu, testId: "settings-nav-model" },
  { id: "agents", label: "Agents", icon: Bot, testId: "settings-nav-agents" },
];

export const SETTINGS_ABOUT_TAB: SettingsNavItem = {
  id: "about",
  label: `About ${APP_BRAND_NAME}`,
  icon: Info,
  testId: "settings-nav-about",
};

export function resolveSettingsTab(section?: string): SettingsTabId {
  switch (section) {
    case "account":
    case "billing":
    case "pricing":
    case "reconciliation":
    case "wallet":
    case "linking":
    case "members":
    case "policy":
    case "sessions":
    case "introspect":
    case "webhooks":
    case "health":
      return "account";
    case "model":
      return "model";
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
    case "ninide-plugin":
      return "agents";
    case "about":
    case "help":
      return "about";
    case "general":
    case "personalize":
    case "shortcuts":
    case "data":
    case "privacy":
    case "notifications":
    default:
      return "general";
  }
}

export function resolveAccountSubTab(section?: string): AccountSubTab {
  switch (section) {
    case "sessions":
    case "introspect":
    case "linking":
      return "sessions";
    case "members":
    case "policy":
      return "tenant";
    case "webhooks":
    case "health":
      return "webhooks";
    default:
      return "billing";
  }
}

export function resolveAgentsSubTab(section?: string): AgentsSubTab {
  switch (section) {
    case "plugins":
    case "ninide-plugin":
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
    tab: "general",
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
    id: "account-casdoor",
    title: "Enterprise Sign-In & Tenant",
    description: "Casdoor SSO, SMS, WeChat login, tenant switcher, and Casdoor server configuration.",
    keywords: "casdoor login sso oauth sms wechat tenant organization sign out",
    tab: "account",
  },
  {
    id: "account-credits",
    title: "Credits, Billing & Commercial Models",
    description: "View credit wallet balance, ledger transactions, invoices, and pricing.",
    keywords: "credits balance ledger billing pricing reconciliation wallet",
    tab: "account",
    subTab: "billing",
  },
  {
    id: "account-sessions",
    title: "Sessions, Account Linking & Tokens",
    description: "Revoke device sessions, unlink providers, and introspect OAuth tokens.",
    keywords: "sessions token introspection linked accounts oauth security",
    tab: "account",
    subTab: "sessions",
  },
  {
    id: "account-tenant",
    title: "Tenant Members, Policies & Webhooks",
    description: "Manage organization members, governance quotas, webhook filters, and gateway health.",
    keywords: "members roles permissions policy kill switch webhooks gateway health",
    tab: "account",
    subTab: "tenant",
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
    title: "Personal API Keys",
    description: "Manage limited personal API keys (OpenAI, Anthropic, DeepSeek).",
    keywords: "api key byok provider openai anthropic deepseek",
    tab: "model",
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
    description: "Overview of browserAgent, searchSubagent, and executionSubagent runtimes.",
    keywords: "subagents browserAgent searchSubagent executionSubagent",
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
