/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import type { AppShellRuntime } from "../app/types";
import { StartupSetup } from "./StartupSetup";
import { StartupWelcome } from "./StartupWelcome";

export type StartupOnboardingStage = "welcome" | "setup";

export interface StartupOnboardingProps {
  stage: StartupOnboardingStage;
  runtime: AppShellRuntime;
  transcript: string;
  importing: boolean;
  onStageChange(stage: StartupOnboardingStage): void;
  onTranscriptChange(transcript: string): void;
  onOpenAgentSettings(): void;
  onImportConversation(): void;
  onComplete(): void;
}

export function StartupOnboarding({
  stage,
  runtime,
  transcript,
  importing,
  onStageChange,
  onTranscriptChange,
  onOpenAgentSettings,
  onImportConversation,
  onComplete,
}: StartupOnboardingProps) {
  if (stage === "welcome") {
    return <StartupWelcome onContinue={() => onStageChange("setup")} />;
  }
  return (
    <StartupSetup
      runtime={runtime}
      transcript={transcript}
      importing={importing}
      onStageChange={onStageChange}
      onTranscriptChange={onTranscriptChange}
      onOpenAgentSettings={onOpenAgentSettings}
      onImportConversation={onImportConversation}
      onComplete={onComplete}
    />
  );
}
