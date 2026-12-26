/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDefaultAgentHostState } from "../../../../../platform/agent/node/host/core/defaultState";
import {
  installModelConfig,
  parseProviderMetaMap,
  readProviderMetaMap,
  restoreProviderMetaMap,
} from "..";

describe("provider metadata import", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("restores provider metadata and refreshes the model runtime without network access", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "app-provider-meta-"));
    tempDirs.push(dir);
    const state = createDefaultAgentHostState();
    const refresh = vi.fn(async () => undefined);
    state.modelRuntime = { refresh } as unknown as ModelRuntime;
    installModelConfig({ state, ninsorAgentHome: () => dir });

    const providerMeta = {
      openai: { enabled: false, label: "Personal OpenAI" },
      custom: { disabledModels: ["private-model"] },
    };

    await restoreProviderMetaMap(providerMeta);

    await expect(readProviderMetaMap()).resolves.toEqual(providerMeta);
    expect(refresh).toHaveBeenCalledWith({ allowNetwork: false });
  });

  it("rejects malformed or unsupported metadata instead of silently dropping it", () => {
    expect(() => parseProviderMetaMap({ openai: { enabled: "false" } })).toThrow(
      "providerMeta.openai.enabled must be a boolean",
    );
    expect(() => parseProviderMetaMap({ openai: { apiKey: "secret" } })).toThrow(
      "providerMeta.openai.apiKey is not supported",
    );
  });
});
