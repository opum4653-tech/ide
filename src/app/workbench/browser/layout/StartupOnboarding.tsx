/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AppShellRuntime, SettingsSection } from "../app/types";
import { StartupSetup } from "./StartupSetup";
import { StartupWelcome } from "./StartupWelcome";

export type StartupOnboardingStage = "welcome" | "setup";

export interface StartupOnboardingProps {
  stage: StartupOnboardingStage;
  runtime: AppShellRuntime;
  onStageChange(stage: StartupOnboardingStage): void;
  onOpenSettingsSection(section: SettingsSection): void;
  onComplete(): void;
}

export function StartupOnboarding({
  stage,
  runtime,
  onStageChange,
  onOpenSettingsSection,
  onComplete,
}: StartupOnboardingProps) {
  if (stage === "welcome") {
    return <StartupWelcome onContinue={() => onStageChange("setup")} />;
  }
  return (
    <StartupSetup
      runtime={runtime}
      onOpenSettingsSection={onOpenSettingsSection}
      onComplete={onComplete}
    />
  );
}
