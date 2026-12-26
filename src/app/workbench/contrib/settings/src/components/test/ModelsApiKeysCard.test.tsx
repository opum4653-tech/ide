// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModelsApiKeysCard } from "../ModelsApiKeysCard";

const mocks = vi.hoisted(() => ({
  providersBenchmark: vi.fn(),
  providersSaveProvider: vi.fn(),
  providersSaveModel: vi.fn(),
  providersDeleteModel: vi.fn(),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  providersBenchmark: mocks.providersBenchmark,
  providersSaveProvider: mocks.providersSaveProvider,
  providersSaveModel: mocks.providersSaveModel,
  providersDeleteModel: mocks.providersDeleteModel,
}));

describe("ModelsApiKeysCard", () => {
  beforeEach(() => {
    mocks.providersBenchmark.mockResolvedValue({
      ok: true,
      providerId: "custom",
      ttftMs: 85,
      totalMs: 92,
      checkedAt: "2026-12-16T00:00:00Z",
    });
    mocks.providersSaveProvider.mockResolvedValue(undefined);
    mocks.providersSaveModel.mockResolvedValue(undefined);
    mocks.providersDeleteModel.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("auto-saves new API keys, preserves exact stored key length on remount, and removes stored key when cleared", async () => {
    const onRefresh = vi.fn();
    const longKey = "sk-48b5d0a1008dfd7a178ea1f6a43c958cd1a238ae76f39188a2184a2107438555";
    render(
      <ModelsApiKeysCard
        providers={[
          {
            id: "openai",
            providerKind: "openai",
            label: "OpenAI",
            enabled: true,
            apiKey: longKey,
            hasStoredSecret: true,
          },
          {
            id: "anthropic",
            providerKind: "anthropic",
            label: "Anthropic",
            enabled: false,
            hasStoredSecret: false,
          },
        ]}
        models={[]}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "API Keys" }));

    const openaiInput = screen.getByLabelText("OpenAI API Key") as HTMLInputElement;
    const anthropicInput = screen.getByLabelText("Anthropic API Key") as HTMLInputElement;

    expect(openaiInput.value).toBe(longKey);
    expect(anthropicInput.value).toBe("");

    fireEvent.change(anthropicInput, { target: { value: "sk-ant-real-key-999" } });
    fireEvent.blur(anthropicInput);

    await waitFor(() => {
      expect(mocks.providersSaveProvider).toHaveBeenCalledWith({
        id: "anthropic",
        providerKind: "anthropic",
        apiKey: "sk-ant-real-key-999",
      });
    });
    expect(anthropicInput.value).toBe("sk-ant-real-key-999");

    fireEvent.change(openaiInput, { target: { value: "" } });
    fireEvent.blur(openaiInput);

    await waitFor(() => {
      expect(mocks.providersSaveProvider).toHaveBeenCalledWith({
        id: "openai",
        providerKind: "openai",
        apiKey: "",
        enabled: false,
      });
    });
    expect(onRefresh).toHaveBeenCalled();
  });

  it("persists clearing Base URL and deleting cleared Model ID so they do not return", async () => {
    const onRefresh = vi.fn();
    render(
      <ModelsApiKeysCard
        providers={[
          {
            id: "anthropic",
            providerKind: "anthropic",
            label: "Anthropic",
            baseUrl: "https://custom.example.com/v1",
            overrideBaseUrl: true,
            enabled: true,
          },
        ]}
        models={[
          {
            providerId: "anthropic",
            modelId: "claude-sonnet-4-5",
            name: "Claude Sonnet 4.5",
          },
        ]}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "API Keys" }));

    const baseUrlInput = screen.getByLabelText("Anthropic Base URL") as HTMLInputElement;
    expect(baseUrlInput.value).toBe("https://custom.example.com/v1");
    fireEvent.change(baseUrlInput, { target: { value: "" } });
    fireEvent.blur(baseUrlInput);

    await waitFor(() => {
      expect(mocks.providersSaveProvider).toHaveBeenCalledWith({
        id: "anthropic",
        providerKind: "anthropic",
        baseUrl: "",
      });
    });

    const modelInput = screen.getByPlaceholderText("e.g. claude-sonnet-4-5") as HTMLInputElement;
    expect(modelInput.value).toBe("claude-sonnet-4-5");
    fireEvent.change(modelInput, { target: { value: "" } });
    fireEvent.blur(modelInput);

    await waitFor(() => {
      expect(mocks.providersDeleteModel).toHaveBeenCalledWith("anthropic", "claude-sonnet-4-5");
    });
  });

  it("replaces Azure OpenAI with universal Custom Provider and preserves full /v1/chat/completions Base URL", async () => {
    const onRefresh = vi.fn();
    render(
      <ModelsApiKeysCard
        providers={[
          {
            id: "custom",
            providerKind: "custom",
            label: "My Gateway",
            baseUrl: "https://example.com/v1/chat/completions",
            overrideBaseUrl: true,
            apiBackend: "chat_completions",
            authScheme: "bearer",
            enabled: true,
          },
        ]}
        models={[]}
        onRefresh={onRefresh}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "API Keys" }));

    expect(screen.queryByText("Use Azure OpenAI")).toBeNull();
    expect(screen.getByText("Use Custom Provider")).toBeTruthy();

    const urlInput = screen.getByLabelText("Custom Base URL") as HTMLInputElement;
    expect(urlInput.value).toBe("https://example.com/v1/chat/completions");

    fireEvent.change(urlInput, { target: { value: "https://api.example.org/v1/chat/completions" } });
    fireEvent.blur(urlInput);

    await waitFor(() => {
      expect(mocks.providersSaveProvider).toHaveBeenCalledWith({
        id: "custom",
        providerKind: "custom",
        baseUrl: "https://api.example.org/v1/chat/completions",
      });
    });

    const modelInput = screen.getByPlaceholderText("e.g. gpt-4o or deepseek-chat") as HTMLInputElement;
    const displayNameInput = screen.getByPlaceholderText("e.g. My Custom Model") as HTMLInputElement;
    expect(displayNameInput.value).toBe("");

    fireEvent.change(modelInput, { target: { value: "free/claude-opus-4.6" } });
    fireEvent.blur(modelInput);

    await waitFor(() => {
      expect(mocks.providersSaveModel).toHaveBeenCalledWith({
        providerId: "custom",
        modelId: "free/claude-opus-4.6",
        name: "",
        reasoning: false,
      });
    });
    expect(displayNameInput.value).toBe("");
  });

  it("exposes Auth Header selector and Test Endpoint probe on Custom Provider", async () => {
    const onNotify = vi.fn();
    render(
      <ModelsApiKeysCard
        providers={[
          {
            id: "custom",
            providerKind: "custom_anthropic",
            label: "Relay",
            baseUrl: "https://relay.example.com/v1",
            overrideBaseUrl: true,
            apiBackend: "messages",
            authScheme: "bearer",
            enabled: true,
          },
        ]}
        models={[
          {
            providerId: "custom",
            modelId: "claude-sonnet-4-5",
            name: "Claude Relay",
          },
        ]}
        onRefresh={vi.fn()}
        onNotify={onNotify}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "API Keys" }));
    expect(screen.getByLabelText("Custom Auth Header")).toBeTruthy();

    fireEvent.click(screen.getByTestId("custom-test-endpoint"));
    await waitFor(() => {
      expect(mocks.providersBenchmark).toHaveBeenCalledWith("custom", "claude-sonnet-4-5");
    });
    expect(screen.getByTestId("custom-endpoint-status").textContent).toContain("Connected (85ms)");
  });
});
