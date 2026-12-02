/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import type { SlotMap } from "@ninide/ui-slots";
import type { StatusItem } from "../components/StatusBar";
export type { SlotMap };

export { TitleBar } from "../components/TitleBar";
export { TopbarActions } from "../components/TopbarActions";
export { TopbarTitle } from "../components/TopbarTitle";
export { WorkspacePicker } from "../components/WorkspacePicker";
export { AssistantTopTabs } from "../components/AssistantTopTabs";
export { AssistantWorkbenchNav } from "../components/AssistantWorkbenchNav";
export {
  assistantPluginTabsFromContributions,
  ASSISTANT_TAB_SECTIONS,
  ASSISTANT_TAB_ROUTE_BY_SECTION,
} from "../components/AssistantTopTabs";
export type { AssistantTopTabItem } from "../components/AssistantTopTabs";
export { SessionControls } from "../components/SessionControls";
export { KeyboardShortcutsDialog, DEFAULT_SHORTCUTS } from "../components/KeyboardShortcutsDialog";
export type { ShortcutEntry } from "../components/KeyboardShortcutsDialog";
export { PlanModeBanner } from "../components/PlanModeBanner";

export { useShortcut } from "./useShortcut";
export type { ShortcutOptions } from "./useShortcut";
export { StartupSplash } from "../components/StartupSplash";
export type { StartupSplashProps } from "../components/StartupSplash";
export { OnboardingChecklist } from "../components/OnboardingChecklist";
export type { OnboardingChecklistProps } from "../components/OnboardingChecklist";
export { StatusBar } from "../components/StatusBar";
export type { StatusBarProps, StatusItem } from "../components/StatusBar";

export { TopbarStatusChip } from "../components/TopbarStatusChip";
export type { TopbarStatusChipProps, TopbarStatusTone } from "../components/TopbarStatusChip";
 
export { ShortcutHint, formatShortcut, detectShortcutPlatform } from "../components/ShortcutHint";
export type {
  ShortcutHintProps,
  ShortcutChord,
  ShortcutChordSpec,
  ShortcutPlatform,
} from "../components/ShortcutHint";
 
export { UpdateDialog } from "../components/UpdateDialog";
export type { UpdateDialogProps, UpdateDialogState, UpdateNotes } from "../components/UpdateDialog";
 
export { ThemeMenuButton } from "../components/ThemeMenuButton";
export type { ThemeMenuButtonProps } from "../components/ThemeMenuButton";
 
export { ThemeBoundary } from "../components/ThemeBoundary";
export type { ThemeBoundaryProps } from "../components/ThemeBoundary";
 
export { TOPBAR_ACTION_SHORTCUTS } from "./topbarShortcuts";
export type { TopbarActionShortcut } from "./topbarShortcuts";

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "shell.statusbar": {
      kind: "single";
      scope: "root";
      owner: {
        left?: StatusItem[];
        right?: StatusItem[];
        renderLeft?(): ReactNode;
        renderRight?(): ReactNode;
        className?: string;
      };
    };

    "details": {
      kind: "single";
      scope: "session-maybe";
      owner: {
         
        visible?: boolean;
        onSelectExpert?: (agent: {
          name: string;
          description?: string;
          scope?: string;
          modelTags?: string[];
        }) => void;
        onToast?: (message: string) => void;
         
        onOpenExperts?: () => void;
      };
    };
  }
}
