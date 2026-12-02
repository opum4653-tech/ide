/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";

export type { SlotMap };

export { OnboardingWizard } from "../components/OnboardingWizard";
export type {
  OnboardingStep,
  OnboardingStepApi,
  OnboardingWizardProps,
} from "../components/OnboardingWizard";
export { DataDirPrompt } from "../components/DataDirPrompt";
export type { DataDirPromptProps } from "../components/DataDirPrompt";
export { FeedbackPopup } from "../components/FeedbackPopup";
export type {
  FeedbackPopupProps,
  FeedbackPayload,
  FeedbackSentiment,
} from "../components/FeedbackPopup";
export { WhatsNewCard } from "../components/WhatsNewCard";
export type { WhatsNewCardProps, WhatsNewItem } from "../components/WhatsNewCard";
export { TourModal, useTourController } from "../tour/components/TourModal";
export type { TourModalProps, TourController, UseTourControllerOptions } from "../tour/components/TourModal";
export { TourSpotlight } from "../tour/components/TourSpotlight";
export type { TourSpotlightProps } from "../tour/components/TourSpotlight";

export {
  ONBOARDING_STORAGE_KEY,
  ONBOARDING_STATE_VERSION,
  activeOnboardingStep,
  clearOnboardingState,
  completeOnboardingStep,
  createInitialOnboardingState,
  defaultOnboardingStorage,
  dismissOnboarding,
  gotoOnboardingStep,
  isOnboardingComplete,
  isOnboardingResumable,
  nextOnboardingStep,
  onboardingProgress,
  prevOnboardingStep,
  readOnboardingState,
  resetOnboarding,
  skipOnboardingStep,
  syncOnboardingSteps,
  writeOnboardingState,
} from "../lib/onboardingReducer";
export type {
  OnboardingState,
  OnboardingStatus,
  OnboardingStepRecord,
  OnboardingStepStatus,
  OnboardingStorageLike,
} from "../lib/onboardingReducer";

export {
  DEFAULT_TOUR_STEPS,
  TOUR_STORAGE_KEY,
  computeCardPosition,
  findAvailableTourIndex,
  inflateTourRect,
  isTourTargetSelector,
  markTourSeen,
  probeTourStep,
  resetTour,
  resolveTourTarget,
  shouldAutoOpenTour,
  toTourRect,
} from "../tour/controller/tourSteps";
export type {
  TourPlacement,
  TourProbe,
  TourRect,
  TourSize,
  TourStep,
  TourStorageLike,
} from "../tour/controller/tourSteps";

declare module "@ninide/ui-slots" {
  interface SlotMap {
     
    "onboarding.wizard": {
      kind: "single";
      scope: "root";
      owner: Record<string, never>;
    };
     
    "onboarding.tour": {
      kind: "single";
      scope: "root";
      owner: Record<string, never>;
    };
     
    "onboarding.data-dir": {
      kind: "single";
      scope: "session-maybe";
      owner: Record<string, never>;
    };
     
    "onboarding.feedback": {
      kind: "single";
      scope: "root";
      owner: Record<string, never>;
    };
     
    "onboarding.whats-new": {
      kind: "single";
      scope: "root";
      owner: Record<string, never>;
    };
  }
}
