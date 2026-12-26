// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelsCatalogCard } from "../ModelsCatalogCard";
import { ModelsApiKeysCard } from "../ModelsApiKeysCard";

const toggleMock = vi.fn(async (_providerId: string, _modelId: string, _enabled: boolean) => undefined);
const benchmarkMock = vi.fn(async (providerId: string, modelId?: string) => ({
  ok: true,
  providerId,
  modelId: modelId ?? "gpt-4o",
  ttftMs: 85,
  totalMs: 110,
  httpStatus: 200,
  checkedAt: new Date().toISOString(),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  providersToggleModel: (providerId: string, modelId: string, enabled: boolean) =>
    toggleMock(providerId, modelId, enabled),
  providersBenchmark: (providerId: string, modelId?: string) =>
    benchmarkMock(providerId, modelId),
}));

describe("ModelsCatalogCard", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("filters models by search, calls live model visibility toggle, and benchmarks endpoint latency", async () => {
    const onRefresh = vi.fn(async () => undefined);
    render(
      <ModelsCatalogCard
        providers={[
          { id: "openai", providerKind: "openai", label: "OpenAI", enabled: true, editable: true },
          { id: "anthropic", providerKind: "anthropic", label: "Anthropic", enabled: true, editable: true },
        ]}
        models={[
          { providerId: "openai", modelId: "gpt-4o", name: "GPT-4o", contextWindow: 128000, enabled: true },
          { providerId: "anthropic", modelId: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", contextWindow: 200000, reasoning: true, enabled: false },
        ]}
        onRefresh={onRefresh}
        onDeleteCustomModel={vi.fn()}
      />,
    );

    expect(screen.getByTestId("model-catalog-row-gpt-4o")).toBeTruthy();
    expect(screen.getByTestId("model-catalog-row-claude-sonnet-4-5")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search models"), { target: { value: "claude" } });
    expect(screen.queryByTestId("model-catalog-row-gpt-4o")).toBeNull();
    expect(screen.getByTestId("model-catalog-row-claude-sonnet-4-5")).toBeTruthy();

    fireEvent.click(screen.getByRole("switch", { name: "Toggle Claude Sonnet 4.5" }));
    await waitFor(() => expect(toggleMock).toHaveBeenCalledWith("anthropic", "claude-sonnet-4-5", true));
    expect(onRefresh).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Benchmark Claude Sonnet 4.5" }));
    await waitFor(() => expect(benchmarkMock).toHaveBeenCalledWith("anthropic", "claude-sonnet-4-5"));
  });

  it("shows empty configured state when no models are configured yet", () => {
    render(
      <ModelsCatalogCard
        providers={[]}
        models={[]}
        onRefresh={vi.fn()}
        onDeleteCustomModel={vi.fn()}
      />,
    );

    expect(screen.getByText("No models configured yet")).toBeTruthy();
    expect(screen.queryByText("No models match your search")).toBeNull();
  });

  it("keeps API Keys accordion collapsed by default until clicked and has no Test buttons", () => {
    render(
      <ModelsApiKeysCard
        providers={[
          { id: "openai", providerKind: "openai", label: "OpenAI", enabled: false },
        ]}
        models={[]}
        onRefresh={vi.fn()}
      />,
    );

    const toggleBtn = screen.getByRole("button", { name: "API Keys" });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("OpenAI API Key")).toBeNull();

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("OpenAI API Key")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Test" })).toBeNull();
    expect(screen.getAllByText("Model ID").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Display Name").length).toBeGreaterThan(0);
  });
});
