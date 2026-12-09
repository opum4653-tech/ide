/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { resolveLiveVoiceProviderKey } from "../voiceLive";

describe("resolveLiveVoiceProviderKey", () => {
  it("throws when auto mode finds neither Gemini nor OpenAI key", async () => {
    await expect(resolveLiveVoiceProviderKey("auto", async () => undefined, {})).rejects.toThrow(
      /No Gemini or OpenAI API key found/i
    );
  });

  it("throws when gemini is requested but no Gemini key is configured", async () => {
    await expect(
      resolveLiveVoiceProviderKey("gemini", async (id) => (id === "openai" ? "sk-openai" : undefined), {})
    ).rejects.toThrow(/Google\/Gemini API key is not configured/i);
  });

  it("throws when openai is requested but no OpenAI key is configured", async () => {
    await expect(
      resolveLiveVoiceProviderKey("openai", async (id) => (id === "google" ? "AIza-gemini" : undefined), {})
    ).rejects.toThrow(/OpenAI API key is not configured/i);
  });

  it("prefers Gemini in auto mode when both keys are present", async () => {
    const resolved = await resolveLiveVoiceProviderKey(
      "auto",
      async (id) => (id === "google" ? "AIza-test" : id === "openai" ? "sk-test" : undefined),
      {}
    );
    expect(resolved).toEqual({ provider: "gemini", apiKey: "AIza-test" });
  });

  it("falls back to OpenAI in auto mode when only OpenAI key is present", async () => {
    const resolved = await resolveLiveVoiceProviderKey(
      "auto",
      async (id) => (id === "openai" ? "sk-only" : undefined),
      {}
    );
    expect(resolved).toEqual({ provider: "openai", apiKey: "sk-only" });
  });

  it("reads environment fallback keys when AuthStorage has no entry", async () => {
    const resolved = await resolveLiveVoiceProviderKey("gemini", async () => undefined, {
      GEMINI_API_KEY: "env-gemini-key",
    });
    expect(resolved).toEqual({ provider: "gemini", apiKey: "env-gemini-key" });
  });
});
