/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@ninide/nls";

import {
  DataDirPrompt,
  FeedbackPopup,
  OnboardingWizard,
  TourModal,
  WhatsNewCard,
  useTourController,
  type DataDirPromptProps,
  type FeedbackPopupProps,
  type OnboardingStep,
  type WhatsNewCardProps,
} from "../controller/index";

import { ONBOARDING_STORAGE_KEY } from "../lib/onboardingReducer";
import { markTourSeen, TOUR_STORAGE_KEY } from "../tour/controller/tourSteps";

import type { UiRuntimeContext } from "@ninide/ui-slots";

function isOnboardingFinished(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { status?: string } | null;
    return parsed?.status === "done" || parsed?.status === "dismissed";
  } catch {
    return false;
  }
}

export const DEFAULT_ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: "welcome",
    title: localize("onboarding.step.welcome.title", "Welcome to NinIDE"),
    description: localize("onboarding.step.welcome.description", "A local-first AI workbench where sessions, files, and outputs stay on your machine. Get started in three steps."),
  },
  {
    id: "first-task",
    title: localize("onboarding.step.firstTask.title", "Start your first task"),
    description: localize("onboarding.step.firstTask.description", "Describe what you want to build in the composer; NinIDE breaks it into steps and produces results."),
  },
  {
    id: "done",
    title: localize("onboarding.step.done.title", "Ready to go"),
    description: localize("onboarding.step.done.description", "Themes, model providers, and data directories can be changed anytime in Settings."),
  },
];

function OnboardingWizardSurface() {

  const [open, setOpen] = useState(true);
   
  const [shellReady, setShellReady] = useState(false);

  useEffect(() => {
    if (!open) return;
    let frame = 0;
    let attempts = 0;
    const check = () => {
      attempts += 1;
      const shell = document.querySelector(".app");
      const hasContent = Boolean(shell && shell.getBoundingClientRect().height > 0);
      if (hasContent || attempts > 60) {
        setShellReady(true);
        return;
      }
      frame = window.requestAnimationFrame(check);
    };
    frame = window.requestAnimationFrame(check);
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  if (!open) return null;
   
  if (!shellReady) return null;
  return (
    <OnboardingWizard
      steps={DEFAULT_ONBOARDING_STEPS}
      onComplete={() => setOpen(false)}
      onSkip={() => setOpen(false)}
      onDismiss={() => setOpen(false)}
    />
  );
}

function TourSurface() {
  const [armed, setArmed] = useState(() => isOnboardingFinished());

  useEffect(() => {
    if (armed) return;
    const id = window.setInterval(() => {
      if (isOnboardingFinished()) {

        try {
          if (window.localStorage.getItem(TOUR_STORAGE_KEY) !== "seen") {
            markTourSeen();
          }
        } catch {   }
        setArmed(true);
      }
    }, 1200);
    return () => window.clearInterval(id);
  }, [armed]);

  useEffect(() => {
    if (!armed) return;
    try {
      if (window.localStorage.getItem(TOUR_STORAGE_KEY) !== "seen") {
        markTourSeen();
      }
    } catch {   }
  }, [armed]);
  const tour = useTourController({ autoOpen: armed });
  if (!tour.open) return null;
  return <TourModal open={tour.open} steps={tour.steps} onFinish={tour.stop} onClose={tour.stop} />;
}

function DataDirPromptSurface(props: Record<string, unknown>) {
  if (typeof props.onSubmit !== "function") return null;
  return <DataDirPrompt {...(props as unknown as DataDirPromptProps)} />;
}

function FeedbackPopupSurface(props: Record<string, unknown>) {
  if (typeof props.onSubmit !== "function") return null;
  return <FeedbackPopup {...(props as unknown as FeedbackPopupProps)} />;
}

function WhatsNewCardSurface(props: Record<string, unknown>) {
  if (typeof props.onDismiss !== "function" || typeof props.version !== "string") return null;
  if (!Array.isArray(props.items)) return null;
  return <WhatsNewCard {...(props as unknown as WhatsNewCardProps)} />;
}

export function apply(ctx: UiRuntimeContext): () => void {
  const registrant = "@ninide/ui-onboarding";
  const disposers: Array<() => void> = [
    ctx.slots.register(
      { name: "onboarding.wizard", kind: "single", scope: "root", registrant },
      OnboardingWizardSurface as never,
    ),
    ctx.slots.register(
      { name: "onboarding.tour", kind: "single", scope: "root", registrant },
      TourSurface as never,
    ),
    ctx.slots.register(
      { name: "onboarding.data-dir", kind: "single", scope: "session-maybe", registrant },
      DataDirPromptSurface as never,
    ),
    ctx.slots.register(
      { name: "onboarding.feedback", kind: "single", scope: "root", registrant },
      FeedbackPopupSurface as never,
    ),
    ctx.slots.register(
      { name: "onboarding.whats-new", kind: "single", scope: "root", registrant },
      WhatsNewCardSurface as never,
    ),
  ];

  return () => {
    for (const dispose of disposers) {
      try {
        dispose();
      } catch {
         
      }
    }
  };
}
