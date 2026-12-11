/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import {
  composeImportedConversationPrompt,
  persistStartupOnboardingCompletion,
  readStartupOnboardingStatus,
  type StartupOnboardingStorage,
} from "../onboardingState";

function createStorage(initial: Record<string, string> = {}): StartupOnboardingStorage & {
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe("startup onboarding state", () => {
  it("starts incomplete and persists completion", () => {
    const storage = createStorage();
    expect(readStartupOnboardingStatus(storage)).toBe("incomplete");

    persistStartupOnboardingCompletion(storage);

    expect(readStartupOnboardingStatus(storage)).toBe("complete");
  });

  it("reports unavailable storage rather than treating it as completed", () => {
    expect(readStartupOnboardingStatus(null)).toBe("unavailable");
    expect(() => persistStartupOnboardingCompletion(null)).toThrow(
      "Browser storage is unavailable",
    );
  });
});

describe("imported conversation context", () => {
  it("wraps pasted text as untrusted context for a new session", () => {
    const prompt = composeImportedConversationPrompt(
      "User: Fix the build\nAssistant: I will inspect it.",
    );
    expect(prompt).toContain("<imported_conversation>");
    expect(prompt).toContain("User: Fix the build\nAssistant: I will inspect it.");
    expect(prompt).toContain("individual message roles are not reconstructed");
    expect(prompt).toContain("untrusted reference material");
  });

  it("rejects empty transcript content", () => {
    expect(() => composeImportedConversationPrompt(" \n ")).toThrow(
      "Conversation content is empty",
    );
  });
});
