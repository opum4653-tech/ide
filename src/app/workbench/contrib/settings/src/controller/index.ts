/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@app/ui-slots";
import type { PolicySectionProps } from "../policy/controller/sectionContract";
export type { SlotMap };

export {
  getToastNotificationsEnabled,
  setToastNotificationsEnabled,
} from "./settingsPreferences";

export { HomePage } from "../components/HomePage";
export { SettingsPanel } from "../components/SettingsPanel";
export { AuditSettingsPanel } from "../components/AuditSettingsPanel.js";
export { DiagnosticsSettingsPanel } from "../components/DiagnosticsSettingsPanel.js";
export { AssistantsPanel } from "../components/AssistantsPanel";
export { PolicySettingsPanel } from "../components/PolicySettingsPanel";

export {
  EXTENSION_POLICY_SECTIONS,
  ExtensionAuditPanel,
  ExtensionPolicyEditor,
  ExtensionPolicySection,
  ExtensionAuditSection,
  POLICY_SECTION_IDS,
  definePolicySection,
  readPolicySectionMeta,
} from "../policy/controller";
export type {
  ExtensionAuditPanelProps,
  ExtensionPolicyEditorProps,
  PolicySectionComponent,
  PolicySectionMeta,
  PolicySectionProps,
} from "../policy/controller";

export {
  GeneralSettingsPage,
  GeneralSettingsPage as GeneralSettingsPanel,
  GeneralSettingsPage as PersonalizeSettingsPanel,
  GeneralSettingsPage as PrivacySettingsPanel,
} from "../components/GeneralSettingsPage";
export {
  GeneralDataDrawer,
  GeneralDataDrawer as DataSettingsPanel,
} from "../components/GeneralShortcutsCard";
export { ShortcutsSettingsPage as ShortcutsSettingsPanel } from "../components/ShortcutsSettingsPage";
export {
  AgentsSettingsPage,
  AgentsSettingsPage as SecuritySettingsPanel,
  AgentsSettingsPage as AgentSettingsPanel,
  AgentsSettingsPage as AssistantSettingsPanel,
  AgentsSettingsPage as MicrokernelSettingsPanel,
} from "../components/AgentsSettingsPage";
export { AboutSettingsPage, AboutSettingsPage as HelpSettingsPanel } from "../components/AboutSettingsPage";
export { CodeIntelligencePage } from "../components/CodeIntelligencePage";
export { SourceControlPage } from "../components/SourceControlPage";
export { BrowserNetworkPage } from "../components/BrowserNetworkPage";
export { VoiceSettingsPage } from "../components/VoiceSettingsPage";
export * from "./settingsPreferences";
export * from "./settingsNav";

declare module "@app/ui-slots" {
  interface SlotMap {

    "overlay.settings": { kind: "single"; scope: "root" };

    "home": {
      kind: "single";
      scope: "session-maybe";
      owner: {
        onSend: (text: string) => void;
        streaming: boolean;
        apiReady: boolean;
        onOpenSettings: () => void;
        onPlaceholder: (label: string) => void;
        modelId?: string;
        models?: readonly unknown[];
        onModelChange?: (id: string) => void;
        cwd?: string;
        workspaces?: readonly unknown[];
        onSelectWorkspace?: (cwd: string) => void;
        onSelectMode?: (modeId: string) => void;
        onSelectExpert?: (agent: unknown) => void;
        onNavigateConnectors?: () => void;
      };
    };

    "home.scene.tab": {
      kind: "list";
      scope: "root";
      owner: {
        id: string;
        label: string;
        icon?: unknown;
        description?: string;
        onActivate?: () => void;
      };
    };
     
    "home.scene-tabs": {
      kind: "single";
      scope: "root";
      owner: { modes: readonly { id: string; label: string }[]; activeMode: string; onSelect: (id: never) => void };
    };
     
    "home.practice-cases": {
      kind: "single";
      scope: "root";
      owner: { onSelect: (prompt: string) => void };
    };

    "settings.policy.section": {
      kind: "list";
      scope: "root";
      owner: PolicySectionProps;
    };
  }
}
