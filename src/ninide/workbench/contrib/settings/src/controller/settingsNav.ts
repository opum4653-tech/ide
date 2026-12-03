/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  Activity,
  Bot,
  Coins,
  Cpu,
  Database,
  Folder,
  HelpCircle,
  KeyRound,
  Keyboard,
  Link2,
  Mail,
  Monitor,
  Palette,
  Puzzle,
  Settings as SettingsIcon,
  Shield,
  SlidersHorizontal,
  User,
  Users,
  Wallet,
  Webhook,
  type LucideIcon,
} from "lucide-react";

export type SectionId =
  | "account"
  | "members"
  | "linking"
  | "webhooks"
  | "billing"
  | "pricing"
  | "reconciliation"
  | "wallet"
  | "policy"
  | "resources"
  | "sessions"
  | "introspect"
  | "health"
  | "agent-mail"
  | "notifications"
  | "general"
  | "agent-settings"
  | "shortcuts"
  | "model"
  | "assistant"
  | "personalize"
  | "data"
  | "security"
  | "help"
  | "diagnostics"
  | "audit"
  | "microkernel"
  | "plugins"
  | "ninide-plugin"
  | "privacy";

export interface NavItem {
  id: SectionId;
  label: string;
  icon: LucideIcon;
  description?: string;
}

export interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  collapsedByDefault?: boolean;
  items: NavItem[];
  subgroups?: { id: string; label: string; items: NavItem[] }[];
  flat?: boolean;
}

export const SETTINGS_NAV_GROUPS: NavGroup[] = [
  {
    id: "general",
    label: "General",
    icon: SettingsIcon,
    items: [
      { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
      { id: "personalize", label: "Personalization", icon: Palette },
      { id: "assistant", label: "Assistant", icon: Bot },
    ],
  },
  {
    id: "agent",
    label: "AI Agents",
    icon: SlidersHorizontal,
    items: [
      { id: "agent-settings", label: "Agent Settings", icon: SlidersHorizontal },
      { id: "model", label: "Models", icon: Cpu },
    ],
  },
  {
    id: "data-security",
    label: "Data & Security",
    icon: Shield,
    items: [
      { id: "data", label: "Data Management", icon: Database },
      { id: "audit", label: "Audit Log", icon: Database },
      { id: "security", label: "Security Center", icon: Shield },
    ],
  },
  {
    id: "about",
    label: "About",
    icon: HelpCircle,
    flat: true,
    items: [
      { id: "help", label: "About NinIDE", icon: HelpCircle },
      { id: "diagnostics", label: "Diagnostics & Logs", icon: Activity },
      { id: "microkernel", label: "System Info", icon: Activity },
    ],
  },
  {
    id: "admin",
    label: "Management Console",
    icon: User,
    collapsedByDefault: true,
    items: [
      { id: "account", label: "Account Management", icon: User },
      { id: "members", label: "Tenant Members", icon: Users },
      { id: "linking", label: "Linked Accounts", icon: Link2 },
      { id: "webhooks", label: "Webhook Subscriptions", icon: Webhook },
      { id: "resources", label: "Resource Catalog", icon: Folder },
      { id: "plugins", label: "Pi Plugins", icon: Puzzle },
      { id: "ninide-plugin", label: "NinIDE Plugins", icon: Bot },
      { id: "policy", label: "Tenant Policies", icon: Shield },
      { id: "sessions", label: "Session Management", icon: Monitor },
      { id: "introspect", label: "Token Introspection", icon: KeyRound },
      { id: "health", label: "Gateway Health", icon: Activity },
      { id: "agent-mail", label: "Agent Email", icon: Mail },
      { id: "notifications", label: "Notification Center", icon: Mail },
      { id: "general", label: "System Settings", icon: SettingsIcon },
    ],
    subgroups: [
      {
        id: "finance",
        label: "Enterprise Finance",
        items: [
          { id: "billing", label: "Enterprise Billing", icon: Wallet },
          { id: "pricing", label: "Credit Pricing", icon: Coins },
          { id: "reconciliation", label: "Cost Reconciliation", icon: Coins },
          { id: "wallet", label: "Deduction Accounts", icon: Wallet },
        ],
      },
    ],
  },
];
