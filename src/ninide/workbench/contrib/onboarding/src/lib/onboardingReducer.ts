/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const ONBOARDING_STORAGE_KEY = "ninide.onboarding.state";

export const ONBOARDING_STATE_VERSION = 1;

export interface OnboardingStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type OnboardingStepStatus = "pending" | "active" | "done" | "skipped";

export type OnboardingStatus = "idle" | "in-progress" | "done" | "dismissed";

export interface OnboardingStepRecord {
  id: string;
  status: OnboardingStepStatus;
}

export interface OnboardingState {
  version: number;
  status: OnboardingStatus;
   
  index: number;
  steps: OnboardingStepRecord[];
  startedAt?: number;
  updatedAt: number;
  completedAt?: number;
}

export function defaultOnboardingStorage(): OnboardingStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function idsOf(state: OnboardingState): string[] {
  return state.steps.map((step) => step.id);
}

function idsFromState(state: OnboardingState, stepIds?: readonly string[]): string[] {
  return stepIds ? [...stepIds] : idsOf(state);
}

function clampIndex(index: number, total: number): number {
  if (total <= 0) return 0;
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(Math.trunc(index), total - 1));
}

export function syncOnboardingSteps(
  state: OnboardingState,
  stepIds: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  const previous = new Map(state.steps.map((step) => [step.id, step.status]));
  const index = clampIndex(state.index, stepIds.length);
  const steps: OnboardingStepRecord[] = stepIds.map((id, i) => {
    const kept = previous.get(id);
    if (kept === "done" || kept === "skipped") return { id, status: kept };
    return { id, status: i === index ? "active" : "pending" };
  });
   
  if (steps.length > 0) steps[index] = { id: steps[index].id, status: "active" };
  return { ...state, steps, index, updatedAt: now };
}

export function createInitialOnboardingState(
  stepIds: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  const steps = stepIds.map((id, i) => ({
    id,
    status: (i === 0 ? "active" : "pending") as OnboardingStepStatus,
  }));
  return {
    version: ONBOARDING_STATE_VERSION,
    status: stepIds.length === 0 ? "done" : "idle",
    index: 0,
    steps,
    startedAt: now,
    updatedAt: now,
    completedAt: stepIds.length === 0 ? now : undefined,
  };
}

export function activeOnboardingStep(state: OnboardingState): OnboardingStepRecord | undefined {
  return state.steps[state.index];
}

export function isOnboardingComplete(state: OnboardingState): boolean {
  return state.status === "done";
}

export function isOnboardingResumable(state: OnboardingState): boolean {
  return state.status === "in-progress" && state.index > 0;
}

export function onboardingProgress(state: OnboardingState): {
  resolved: number;
  total: number;
  percent: number;
} {
  const total = state.steps.length;
  const resolved = state.steps.filter(
    (step) => step.status === "done" || step.status === "skipped",
  ).length;
  const percent = total === 0 ? 100 : Math.round((resolved / total) * 100);
  return { resolved, total, percent };
}

function withActive(state: OnboardingState, index: number, now: number): OnboardingState {
  const steps = state.steps.map((step, i) => ({
    id: step.id,
    status: (i === index
      ? "active"
      : step.status === "active"
        ? "pending"
        : step.status) as OnboardingStepStatus,
  }));
  return { ...state, index, steps, updatedAt: now };
}

function markCurrent(state: OnboardingState, status: OnboardingStepStatus): OnboardingStepRecord[] {
  return state.steps.map((step, i) => (i === state.index ? { ...step, status } : { ...step }));
}

export function nextOnboardingStep(
  state: OnboardingState,
  stepIds?: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  const synced = syncOnboardingSteps(state, idsFromState(state, stepIds), now);
  const steps = markCurrent(synced, "done");
  const isLast = synced.index >= synced.steps.length - 1;
  if (synced.steps.length === 0 || isLast) {
    return {
      ...synced,
      status: "done",
      steps,
      updatedAt: now,
      completedAt: synced.completedAt ?? now,
    };
  }
  const advanced: OnboardingState = { ...synced, status: "in-progress", steps };
  return withActive(advanced, synced.index + 1, now);
}

export function prevOnboardingStep(
  state: OnboardingState,
  stepIds?: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  const synced = syncOnboardingSteps(state, idsFromState(state, stepIds), now);
  if (synced.index <= 0) return withActive(synced, 0, now);
  const reopened: OnboardingState =
    synced.status === "done"
      ? { ...synced, status: "in-progress", completedAt: undefined }
      : synced;
  return withActive(reopened, synced.index - 1, now);
}

export function skipOnboardingStep(
  state: OnboardingState,
  stepIds?: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  const synced = syncOnboardingSteps(state, idsFromState(state, stepIds), now);
  const steps = markCurrent(synced, "skipped");
  const isLast = synced.index >= synced.steps.length - 1;
  if (synced.steps.length === 0 || isLast) {
    return {
      ...synced,
      status: "done",
      steps,
      updatedAt: now,
      completedAt: synced.completedAt ?? now,
    };
  }
  const advanced: OnboardingState = { ...synced, status: "in-progress", steps };
  return withActive(advanced, synced.index + 1, now);
}

export function completeOnboardingStep(
  state: OnboardingState,
  stepIds?: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  const synced = syncOnboardingSteps(state, idsFromState(state, stepIds), now);
  return {
    ...synced,
    status: synced.status === "idle" ? "in-progress" : synced.status,
    steps: markCurrent(synced, "done"),
    updatedAt: now,
  };
}

export function gotoOnboardingStep(
  state: OnboardingState,
  index: number,
  stepIds?: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  const synced = syncOnboardingSteps(state, idsFromState(state, stepIds), now);
  const target = clampIndex(index, synced.steps.length);
  const reopened: OnboardingState =
    synced.status === "done" && target < synced.steps.length - 1
      ? { ...synced, status: "in-progress", completedAt: undefined }
      : synced;
  return withActive(reopened, target, now);
}

export function dismissOnboarding(
  state: OnboardingState,
  now: number = Date.now(),
): OnboardingState {
  return { ...state, status: "dismissed", updatedAt: now };
}

export function resetOnboarding(
  stepIds: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  return createInitialOnboardingState(stepIds, now);
}

function isStorageLike(value: unknown): value is OnboardingStorageLike {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as OnboardingStorageLike).getItem === "function" &&
    typeof (value as OnboardingStorageLike).setItem === "function"
  );
}

function isValidState(value: unknown): value is OnboardingState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as OnboardingState;
  return (
    candidate.version === ONBOARDING_STATE_VERSION &&
    Array.isArray(candidate.steps) &&
    candidate.steps.every(
      (step) =>
        !!step &&
        typeof step.id === "string" &&
        (step.status === "pending" ||
          step.status === "active" ||
          step.status === "done" ||
          step.status === "skipped"),
    ) &&
    typeof candidate.index === "number" &&
    (candidate.status === "idle" ||
      candidate.status === "in-progress" ||
      candidate.status === "done" ||
      candidate.status === "dismissed")
  );
}

export function readOnboardingState(
  storage: OnboardingStorageLike | null | undefined,
  stepIds: readonly string[],
  now: number = Date.now(),
): OnboardingState {
  if (!isStorageLike(storage)) return createInitialOnboardingState(stepIds, now);
  let raw: string | null = null;
  try {
    raw = storage.getItem(ONBOARDING_STORAGE_KEY);
  } catch {
    return createInitialOnboardingState(stepIds, now);
  }
  if (!raw) return createInitialOnboardingState(stepIds, now);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createInitialOnboardingState(stepIds, now);
  }
  if (!isValidState(parsed)) return createInitialOnboardingState(stepIds, now);
  return syncOnboardingSteps({ ...parsed }, stepIds, now);
}

export function writeOnboardingState(
  storage: OnboardingStorageLike | null | undefined,
  state: OnboardingState,
): boolean {
  if (!isStorageLike(storage)) return false;
  try {
    storage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearOnboardingState(storage: OnboardingStorageLike | null | undefined): void {
  if (!isStorageLike(storage) || typeof storage.removeItem !== "function") return;
  try {
    storage.removeItem(ONBOARDING_STORAGE_KEY);
  } catch {
     
  }
}
