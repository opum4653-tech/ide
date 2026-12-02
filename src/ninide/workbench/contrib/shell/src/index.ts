/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";
import type { SlotMap } from "@ninide/ui-slots";
import type { StatusItem } from "./StatusBar";
export type { SlotMap };

export { TitleBar } from "./TitleBar";
export { TopbarActions } from "./TopbarActions";
export { TopbarTitle } from "./TopbarTitle";
export { WorkspacePicker } from "./WorkspacePicker";
export { AssistantTopTabs } from "./AssistantTopTabs";
export { AssistantWorkbenchNav } from "./AssistantWorkbenchNav";
export {
  assistantPluginTabsFromContributions,
  ASSISTANT_TAB_SECTIONS,
  ASSISTANT_TAB_ROUTE_BY_SECTION,
} from "./AssistantTopTabs";
export type { AssistantTopTabItem } from "./AssistantTopTabs";
export { SessionControls } from "./SessionControls";
export { KeyboardShortcutsDialog, DEFAULT_SHORTCUTS } from "./KeyboardShortcutsDialog";
export type { ShortcutEntry } from "./KeyboardShortcutsDialog";
export { PlanModeBanner } from "./PlanModeBanner";

export { useShortcut } from "./useShortcut";
export type { ShortcutOptions } from "./useShortcut";
export { StartupSplash } from "./StartupSplash";
export type { StartupSplashProps } from "./StartupSplash";
export { OnboardingChecklist } from "./OnboardingChecklist";
export type { OnboardingChecklistProps } from "./OnboardingChecklist";
export { StatusBar } from "./StatusBar";
export type { StatusBarProps, StatusItem } from "./StatusBar";

export { TopbarStatusChip } from "./TopbarStatusChip";
export type { TopbarStatusChipProps, TopbarStatusTone } from "./TopbarStatusChip";
 
export { ShortcutHint, formatShortcut, detectShortcutPlatform } from "./ShortcutHint";
export type {
  ShortcutHintProps,
  ShortcutChord,
  ShortcutChordSpec,
  ShortcutPlatform,
} from "./ShortcutHint";
 
export { UpdateDialog } from "./UpdateDialog";
export type { UpdateDialogProps, UpdateDialogState, UpdateNotes } from "./UpdateDialog";
 
export { ThemeMenuButton } from "./ThemeMenuButton";
export type { ThemeMenuButtonProps } from "./ThemeMenuButton";
 
export { ThemeBoundary } from "./ThemeBoundary";
export type { ThemeBoundaryProps } from "./ThemeBoundary";
 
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
