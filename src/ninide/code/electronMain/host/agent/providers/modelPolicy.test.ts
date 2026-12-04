/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { createDefaultAgentHostState } from "../mainAgent/core/defaultState";
import {
  ALLOWED_USER_BYOK_KINDS,
  MAX_USER_BYOK_PROVIDERS,
  SERVER_PROVIDER_ID,
  assertDeleteProviderAllowed,
  assertModelMutationAllowed,
  classifyProviderOrigin,
  evaluateSaveProviderPolicy,
  isProviderVisibleUnderPolicy,
} from "./modelPolicy";
import {
  installServerCatalog,
  readCachedServerCatalog,
  syncServerModelsCatalog,
} from "./serverCatalog";

describe("Server and limited personal API model governance", () => {
  const originalServerUrl = process.env.NINIDE_SERVER_MODELS_URL;
  const tempDirs: string[] = [];

  afterEach(() => {
    if (originalServerUrl === undefined) delete process.env.NINIDE_SERVER_MODELS_URL;
    else process.env.NINIDE_SERVER_MODELS_URL = originalServerUrl;

    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("classifies server and limited user-byok providers and hides disallowed ones", () => {
    expect(classifyProviderOrigin(SERVER_PROVIDER_ID)).toBe("server");
    for (const kind of ALLOWED_USER_BYOK_KINDS) {
      expect(classifyProviderOrigin(kind, kind)).toBe("user-byok");
      expect(isProviderVisibleUnderPolicy(kind, kind)).toBe(true);
    }
    expect(classifyProviderOrigin("sandbase", "sandbase")).toBeNull();
    expect(classifyProviderOrigin("orcarouter", "orcarouter")).toBeNull();
    expect(isProviderVisibleUnderPolicy("sandbase", "sandbase")).toBe(false);
  });

  it("enforces MAX_USER_BYOK_PROVIDERS and rejects server edits or disallowed providers", () => {
    const existing = {
      openai: { providerKind: "openai" },
      anthropic: { providerKind: "anthropic" },
    };

    expect(evaluateSaveProviderPolicy({ id: "openai", providerKind: "openai" }, existing).ok).toBe(true);
    expect(MAX_USER_BYOK_PROVIDERS).toBe(2);

    const overLimit = evaluateSaveProviderPolicy({ id: "deepseek", providerKind: "deepseek" }, existing);
    expect(overLimit.ok).toBe(false);
    if (!overLimit.ok) {
      expect(overLimit.code).toBe("BYOK_LIMIT_REACHED");
    }

    const disallowed = evaluateSaveProviderPolicy({ id: "sandbase", providerKind: "sandbase" }, {});
    expect(disallowed.ok).toBe(false);
    if (!disallowed.ok) {
      expect(disallowed.code).toBe("PROVIDER_NOT_ALLOWED");
    }

    const serverEdit = evaluateSaveProviderPolicy({ id: SERVER_PROVIDER_ID, providerKind: "openai" }, {});
    expect(serverEdit.ok).toBe(false);
    expect(() => assertDeleteProviderAllowed(SERVER_PROVIDER_ID)).toThrow();
    expect(() => assertModelMutationAllowed(SERVER_PROVIDER_ID)).toThrow();
  });

  it("syncs server models into local cache and registers ninide-server without user API key", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "ninide-server-catalog-"));
    tempDirs.push(dir);
    const state = createDefaultAgentHostState();
    const registered: Array<{ name: string; config: Record<string, unknown> }> = [];
    state.modelRuntime = {
      registerProvider: (name: string, config: Record<string, unknown>) => {
        registered.push({ name, config });
      },
    } as unknown as ModelRuntime;

    installServerCatalog({ state, piHome: () => dir });
    process.env.NINIDE_SERVER_MODELS_URL = "https://models.ninide.example/v1/models";

    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          label: "NinIDE Cloud",
          baseUrl: "https://gateway.ninide.example/v1",
          models: [
            { id: "ninide/coder-fast", name: "NinIDE Coder Fast", reasoning: true, contextWindow: 128000 },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const result = await syncServerModelsCatalog(fakeFetch);
    expect(result.ok).toBe(true);
    expect(result.status).toBe("synced");
    expect(result.modelsCount).toBe(1);
    expect(registered.some((entry) => entry.name === SERVER_PROVIDER_ID)).toBe(true);

    const cached = await readCachedServerCatalog();
    expect(cached?.providerId).toBe(SERVER_PROVIDER_ID);
    expect(cached?.models[0]?.id).toBe("ninide/coder-fast");
  });
});
