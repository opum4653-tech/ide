// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModelsApiKeysCard } from "../ModelsApiKeysCard";

const mocks = vi.hoisted(() => ({
  providersSaveProvider: vi.fn(),
  providersSaveModel: vi.fn(),
  providersDeleteModel: vi.fn(),
}));

vi.mock("@app/ui-contract/pi-client", () => ({
  providersSaveProvider: mocks.providersSaveProvider,
  providersSaveModel: mocks.providersSaveModel,
  providersDeleteModel: mocks.providersDeleteModel,
}));

describe("ModelsApiKeysCard", () => {
  beforeEach(() => {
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
        overrideBaseUrl: false,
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
});
