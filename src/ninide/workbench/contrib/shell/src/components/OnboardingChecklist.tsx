/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { localize } from "@ninide/nls";
import { APP_BRAND_NAME } from "@ninide/platform/app-version";

const STORAGE_KEY = "ninide:onboarding-complete";

export interface OnboardingChecklistProps {
   
  force?: boolean;
  onComplete?: () => void;
}

interface Step {
  id: string;
  label: string;
  description: string;
  action?: () => void;
  done?: boolean;
}

export function OnboardingChecklist({ force = false, onComplete }: OnboardingChecklistProps) {
  const [completed, setCompleted] = useState<Record<string, boolean>>(() => {
    if (force) return {};
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const steps: Step[] = [
    {
      id: "workspace",
      label: localize("shell.onboarding.workspaceLabel", "Set up workspace"),
      description: localize("shell.onboarding.workspaceDesc", "Choose a local directory to store your projects and sessions."),
    },
    {
      id: "model",
      label: localize("shell.onboarding.modelLabel", "Select default model"),
      description: localize("shell.onboarding.modelDesc", "Choose the language model you want to use by default."),
    },
    {
      id: "skill",
      label: localize("shell.onboarding.skillLabel", "Install your first skill"),
      description: localize("shell.onboarding.skillDesc", "Install a workflow from the skill marketplace to explore {0}.", APP_BRAND_NAME),
    },
  ];

  function markDone(id: string) {
    const next = { ...completed, [id]: true };
    setCompleted(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
       
    }
    if (steps.every((s) => next[s.id])) {
      onComplete?.();
    }
  }

  const allDone = steps.every((s) => completed[s.id]);
  if (allDone && !force) return null;

  return (
    <section className="onboarding-checklist" aria-labelledby="onboarding-title">
      <h2 id="onboarding-title" className="onboarding-checklist__title">
        {localize("shell.onboarding.welcomeTitle", "Welcome to {0}", APP_BRAND_NAME)}
      </h2>
      <p className="onboarding-checklist__subtitle">{localize("shell.onboarding.subtitle", "Complete these 3 steps to get started:")}</p>
      <ol className="onboarding-checklist__list">
        {steps.map((step) => (
          <li
            key={step.id}
            className={`onboarding-checklist__item ${completed[step.id] ? "is-done" : ""}`}
          >
            <button
              type="button"
              onClick={() => markDone(step.id)}
              disabled={completed[step.id]}
              aria-pressed={completed[step.id]}
            >
              <span className="onboarding-checklist__check">
                {completed[step.id] ? "✓" : "○"}
              </span>
              <span className="onboarding-checklist__label">{step.label}</span>
            </button>
            <span className="onboarding-checklist__desc">{step.description}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
