/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { localize } from "@app/nls";
import { product } from "@app/product";
import { Modal } from "@app/ui-primitives";

import {
  activeOnboardingStep,
  completeOnboardingStep,
  defaultOnboardingStorage,
  dismissOnboarding,
  gotoOnboardingStep,
  nextOnboardingStep,
  onboardingProgress,
  prevOnboardingStep,
  readOnboardingState,
  skipOnboardingStep,
  syncOnboardingSteps,
  writeOnboardingState,
  type OnboardingState,
  type OnboardingStorageLike,
} from "../lib/onboardingReducer";

import styles from "../styles/OnboardingWizard.module.css";

export interface OnboardingStep {
  id: string;
  title: string;
  description?: string;
   
  optional?: boolean;
   
  nextLabel?: string;
   
  blocked?: boolean;
  render?(api: OnboardingStepApi): ReactNode;
}

export interface OnboardingStepApi {
  step: OnboardingStep;
  index: number;
  total: number;
  state: OnboardingState;
  next(): void;
  back(): void;
  skip(): void;
  complete(): void;
}

export interface OnboardingWizardProps {
  steps: OnboardingStep[];
   
  open?: boolean;
   
  index?: number;
  onIndexChange?(index: number, step: OnboardingStep): void;
   
  storage?: OnboardingStorageLike | null;
  onStepChange?(step: OnboardingStep, index: number): void;
  onComplete?(): void;

  onSkip?(): void;

  onDismiss?(): void;
  busy?: boolean;
  title?: string;
  className?: string;
}

const EMPTY_STEP: OnboardingStep = { id: "__empty__", title: "" };

export function OnboardingWizard({
  steps,
  open,
  index,
  onIndexChange,
  storage,
  onStepChange,
  onComplete,
  onSkip,
  onDismiss,
  busy = false,
  title = localize("onboarding.wizard.title", "Get started with {0}", product.nameShort),
  className,
}: OnboardingWizardProps) {

  const stepIdsKey = steps.map((entry) => entry.id).join("\u0000");
  const stepIds = useMemo(
    () => (stepIdsKey.length === 0 ? [] : stepIdsKey.split("\u0000")),
    [stepIdsKey],
  );
  const resolvedStorage = useMemo(
    () => (storage === undefined ? defaultOnboardingStorage() : storage),
    [storage],
  );

  const [state, setState] = useState<OnboardingState>(() =>
    readOnboardingState(resolvedStorage, stepIds),
  );
  const completedRef = useRef(false);
  const syncedKeyRef = useRef(stepIdsKey);

  useEffect(() => {
    if (syncedKeyRef.current === stepIdsKey) return;
    syncedKeyRef.current = stepIdsKey;
    setState((prev) => {
      const persisted = readOnboardingState(resolvedStorage, stepIds);
      const persistedHasProgress = persisted.steps.some(
        (entry) => entry.status === "done" || entry.status === "skipped",
      );

      if (persistedHasProgress && persisted.steps.length === stepIds.length) return persisted;
      return syncOnboardingSteps(prev, stepIds);
    });
    completedRef.current = false;
  }, [resolvedStorage, stepIds, stepIdsKey]);

  useEffect(() => {
    if (index === undefined) return;
    setState((prev) => (prev.index === index ? prev : gotoOnboardingStep(prev, index, stepIds)));
  }, [index, stepIds]);

  const current = index ?? state.index;
  const step: OnboardingStep = steps[current] ?? steps[0] ?? EMPTY_STEP;
  const total = steps.length;
  const isLast = total === 0 || current >= total - 1;
  const progress = onboardingProgress(state);
  const visible = open ?? (state.status !== "done" && state.status !== "dismissed");

  const commit = useCallback(
    (next: OnboardingState) => {
      setState(next);
      writeOnboardingState(resolvedStorage, next);
    },
    [resolvedStorage],
  );

  const dismissWhole = useCallback(
    (notify?: () => void) => {
      const next = dismissOnboarding(state);
      commit(next);
      notify?.();
    },
    [state, commit],
  );

  const goNext = useCallback(() => {
    const next = nextOnboardingStep(state, stepIds);
    commit(next);
    if (next.status === "done") {
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete?.();
      }
      return;
    }
    onIndexChange?.(next.index, steps[next.index] ?? step);
    onStepChange?.(steps[next.index] ?? step, next.index);
  }, [state, stepIds, commit, onComplete, onIndexChange, onStepChange, steps, step]);

  const goBack = useCallback(() => {
    const next = prevOnboardingStep(state, stepIds);
    commit(next);
    onIndexChange?.(next.index, steps[next.index] ?? step);
    onStepChange?.(steps[next.index] ?? step, next.index);
  }, [state, stepIds, commit, onIndexChange, onStepChange, steps, step]);

  const goSkip = useCallback(() => {
    const next = skipOnboardingStep(state, stepIds);
    commit(next);
    if (next.status === "done") {
      onComplete?.();
      return;
    }
    onIndexChange?.(next.index, steps[next.index] ?? step);
    onStepChange?.(steps[next.index] ?? step, next.index);
  }, [state, stepIds, commit, onComplete, onIndexChange, onStepChange, steps, step]);

  const api = useMemo<OnboardingStepApi>(
    () => ({
      step,
      index: current,
      total,
      state,
      next: goNext,
      back: goBack,
      skip: goSkip,
       
      complete: () => commit(completeOnboardingStep(state, stepIds)),
    }),
    [step, current, total, state, goNext, goBack, goSkip, stepIds, commit, onComplete],
  );

  useEffect(() => {
    if (!visible) return;
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (event.key === "Escape" && (onDismiss || onSkip)) {
        event.preventDefault();
        dismissWhole(onDismiss ?? onSkip);
        return;
      }
      if (event.key === "ArrowRight" && !busy && !step.blocked) {
        event.preventDefault();
        goNext();
      }
      if (event.key === "ArrowLeft" && current > 0) {
        event.preventDefault();
        goBack();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [visible, busy, step.blocked, current, goNext, goBack, onDismiss, onSkip, dismissWhole]);

  if (!visible || total === 0) return null;

  const activeRecord = activeOnboardingStep(state);
  const canSkipStep = Boolean(step.optional);
  const nextDisabled = busy || Boolean(step.blocked);

  return (
    <Modal
      open={visible}
      onClose={() => {
        if (!busy && (onDismiss || onSkip)) dismissWhole(onDismiss ?? onSkip);
      }}
      unstyledBody
      className={className ? `${styles.card} ${className}` : styles.card}
      ariaLabel={title}
    >
      <div
        data-testid="onboarding-wizard"
        data-step-id={step.id}
        data-step-index={current}
      >
        <header className={styles.header}>
          <div className={styles.dots} role="tablist" aria-label={localize("onboarding.wizard.progressAria", "Onboarding progress")}>
            {steps.map((entry, i) => {
              const record = state.steps.find((item) => item.id === entry.id);
              const stateKind = record?.status ?? "pending";
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={i === current}
                  aria-label={localize("onboarding.wizard.stepAria", "Step {0}: {1}", i + 1, entry.title)}
                  className={`${styles.dot} ${i === current ? styles.dotActive : ""} ${
                    stateKind === "done" ? styles.dotDone : ""
                  } ${stateKind === "skipped" ? styles.dotSkipped : ""}`}
                  data-testid="onboarding-dot"
                  data-state={stateKind}
                  disabled={i > current}
                  onClick={() => {
                    if (i === current) return;
                    commit(gotoOnboardingStep(state, i, stepIds));
                    onIndexChange?.(i, steps[i]);
                    onStepChange?.(steps[i], i);
                  }}
                />
              );
            })}
          </div>
          <div className={styles.headerMeta}>
            <span className={styles.counter} data-testid="onboarding-counter">
              {current + 1} / {total}
            </span>
            {onDismiss && (
              <button
                type="button"
                className={styles.close}
                onClick={() => dismissWhole(onDismiss)}
                aria-label={localize("onboarding.wizard.closeAria", "Close onboarding")}
                data-testid="onboarding-close"
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>

        <div className={styles.body}>
          <h2 className={styles.title} data-testid="onboarding-title">
            {step.title}
          </h2>
          {step.description && (
            <p className={styles.description} data-testid="onboarding-description">
              {step.description}
            </p>
          )}
          <div className={styles.content} data-testid="onboarding-content">
            {step.render ? step.render(api) : null}
          </div>
        </div>

        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.ghost}
            onClick={goBack}
            disabled={current === 0}
            data-testid="onboarding-back"
          >
            {localize("onboarding.wizard.back", "Back")}
          </button>
          <div className={styles.footerRight}>
            {canSkipStep && (
              <button
                type="button"
                className={styles.ghost}
                onClick={goSkip}
                disabled={busy}
                data-testid="onboarding-skip"
              >
                {localize("onboarding.wizard.skip", "Skip this step")}
              </button>
            )}
            <button
              type="button"
              className={styles.primary}
              onClick={goNext}
              disabled={nextDisabled}
              data-testid="onboarding-next"
              data-last={isLast ? "true" : "false"}
            >
              {isLast ? localize("onboarding.wizard.done", "Done") : (step.nextLabel ?? localize("onboarding.wizard.next", "Next"))}
            </button>
          </div>
        </footer>

        <div className={styles.progressBar} aria-hidden="true">
          <span style={{ width: `${progress.percent}%` }} />
        </div>
        <span className={styles.srOnly} data-testid="onboarding-progress">
          {progress.percent}%
        </span>
        <span className={styles.srOnly} data-testid="onboarding-status">
          {activeRecord?.status ?? "pending"}
        </span>
      </div>
    </Modal>
  );
}
