/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { composeImportedConversationPrompt } from "../onboardingState";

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
