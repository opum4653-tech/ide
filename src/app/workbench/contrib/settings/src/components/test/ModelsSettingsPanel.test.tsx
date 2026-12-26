// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModelsSettingsPanel } from "../ModelsSettingsPanel";

const mocks = vi.hoisted(() => ({
  providersList: vi.fn(),
  providersPolicy: vi.fn(),
  internalReload: vi.fn(),
}));

vi.mock("@app/nls", () => ({
  localize: (_key: string, fallback: string) => fallback,
}));

vi.mock("@app/platform/electronApi", () => ({
  confirm: vi.fn(async () => true),
}));

vi.mock("@app/contract/ninsorAgentClient", () => ({
  flattenModels: () => [],
  internalReload: mocks.internalReload,
  providersDeleteModel: vi.fn(),
  providersList: mocks.providersList,
  providersPolicy: mocks.providersPolicy,
  providersSyncServer: vi.fn(),
}));

vi.mock("../ModelsApiKeysCard", () => ({
  ModelsApiKeysCard: ({ onRefresh }: { onRefresh: () => void | Promise<void> }) => (
    <button type="button" onClick={() => void onRefresh()}>
      Refresh keys
    </button>
  ),
}));

vi.mock("../ModelsCatalogCard", () => ({ ModelsCatalogCard: () => null }));
vi.mock("../ModelsRoutingCard", () => ({ ModelsRoutingCard: () => null }));

describe("ModelsSettingsPanel", () => {
  beforeEach(() => {
    mocks.providersList.mockResolvedValue({
      providers: [
        {
          id: "openai",
          providerKind: "openai",
          label: "OpenAI",
          baseUrl: "https://api.openai.com/v1",
          enabled: true,
        },
      ],
      models: [],
    });
    mocks.providersPolicy.mockResolvedValue(null);
    mocks.internalReload.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("loads providers and refreshes catalog on trigger", async () => {
    render(<ModelsSettingsPanel />);

    const refreshBtn = await screen.findByRole("button", { name: "Refresh keys" });
    fireEvent.click(refreshBtn);

    await waitFor(() => {
      expect(mocks.internalReload).toHaveBeenCalledWith("models");
    });
  });
});
