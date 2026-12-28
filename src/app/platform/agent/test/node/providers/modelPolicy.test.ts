/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { installAgentHostAdapter } from "../../../../../code/electronMain/agent/agentHostAdapter";
import { casdoorAuth, _resetCasdoorAuthForTests } from "../../../../../code/electronMain/authentication/casdoorAuth";
import { casdoorResources } from "../../../../../code/electronMain/authentication/casdoorResources";
import { createDefaultAgentHostState } from "../../../node/agent/defaultState";
import { installModelConfig, readModelsConfig, saveModel, saveProvider } from "../../../node/providers";
import {
  ALLOWED_USER_BYOK_KINDS,
  MAX_USER_BYOK_PROVIDERS,
  SERVER_PROVIDER_ID,
  assertDeleteProviderAllowed,
  assertModelMutationAllowed,
  classifyProviderOrigin,
  evaluateSaveProviderPolicy,
  isProviderVisibleUnderPolicy,
} from "../../../node/providers/modelPolicy";
import {
  hydrateCachedServerCatalog,
  installServerCatalog,
  readCachedServerCatalog,
  syncServerModelsCatalog,
} from "../../../node/providers/serverCatalog";

describe("Global multi-provider and server model governance", () => {
  const originalServerUrl = process.env.APP_SERVER_MODELS_URL;
  const originalServerBaseUrl = process.env.APP_SERVER_BASE_URL;
  const originalCasdoorResourceUrl = process.env.APP_CASDOOR_RESOURCE_API_URL;
  const tempDirs: string[] = [];

  beforeEach(() => {
    installAgentHostAdapter();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    _resetCasdoorAuthForTests();
    if (originalServerUrl === undefined) delete process.env.APP_SERVER_MODELS_URL;
    else process.env.APP_SERVER_MODELS_URL = originalServerUrl;
    if (originalServerBaseUrl === undefined) delete process.env.APP_SERVER_BASE_URL;
    else process.env.APP_SERVER_BASE_URL = originalServerBaseUrl;
    if (originalCasdoorResourceUrl === undefined) delete process.env.APP_CASDOOR_RESOURCE_API_URL;
    else process.env.APP_CASDOOR_RESOURCE_API_URL = originalCasdoorResourceUrl;

    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("classifies server and all BYOK/custom providers as visible", () => {
    expect(classifyProviderOrigin(SERVER_PROVIDER_ID)).toBe("server");
    for (const kind of ALLOWED_USER_BYOK_KINDS) {
      expect(classifyProviderOrigin(kind, kind)).toBe("user-byok");
      expect(isProviderVisibleUnderPolicy(kind, kind)).toBe(true);
    }
    expect(classifyProviderOrigin("sandbase", "sandbase")).toBe("user-byok");
    expect(classifyProviderOrigin("amazon-bedrock", "amazon-bedrock")).toBe("user-byok");
    expect(classifyProviderOrigin("azure-openai-responses", "azure-openai-responses")).toBe("user-byok");
    expect(classifyProviderOrigin("xai", "xai")).toBe("user-byok");
    expect(isProviderVisibleUnderPolicy("custom-local", "custom")).toBe(true);
  });

  it("allows unlimited personal/cloud/custom providers while keeping app-server read-only", () => {
    const existing = {
      openai: { providerKind: "openai" },
      anthropic: { providerKind: "anthropic" },
      google: { providerKind: "google" },
      "amazon-bedrock": { providerKind: "amazon-bedrock" },
    };

    expect(MAX_USER_BYOK_PROVIDERS).toBeGreaterThan(100);
    expect(evaluateSaveProviderPolicy({ id: "deepseek", providerKind: "deepseek" }, existing).ok).toBe(true);
    expect(evaluateSaveProviderPolicy({ id: "xai", providerKind: "xai" }, existing).ok).toBe(true);
    expect(evaluateSaveProviderPolicy({ id: "ollama", providerKind: "ollama" }, existing).ok).toBe(true);
  });

  it("re-infers API-appropriate compat and keyless authHeader safely on saveProvider and saveModel", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "app-custom-provider-"));
    tempDirs.push(dir);
    const state = createDefaultAgentHostState();
    state.modelRuntime = {
      getRegisteredProviderIds: () => ["custom"],
      setRuntimeApiKey: vi.fn(async () => undefined),
      removeRuntimeApiKey: vi.fn(async () => undefined),
      refresh: vi.fn(async () => undefined),
    } as unknown as ModelRuntime;
    installModelConfig({ state, ninsorAgentHome: () => dir });

    // Keyless local OpenAI-compatible server must not set authHeader=true (avoids Pi 'authHeader requires a resolved API key' crash)
    await saveProvider({
      id: "custom",
      providerKind: "custom",
      baseUrl: "http://127.0.0.1:8080/v1",
      apiBackend: "chat_completions",
      authScheme: "bearer",
      enabled: true,
    });
    await saveModel({
      providerId: "custom",
      modelId: "deepseek-r1",
      reasoning: true,
    });
    let cfg = await readModelsConfig();
    expect(cfg.providers.custom.api).toBe("openai-completions");
    expect(cfg.providers.custom.authHeader).toBe(false);
    expect(cfg.providers.custom.models[0].compat).toMatchObject({
      supportsStore: false,
      requiresReasoningContentOnAssistantMessages: true,
    });

    // Switching custom provider to Anthropic-compatible + Bearer strips stale OpenAI compat keys cleanly
    await saveProvider({
      id: "custom",
      providerKind: "custom_anthropic",
      baseUrl: "https://relay.example.com/v1",
      apiBackend: "messages",
      authScheme: "bearer",
      apiKey: "sk-custom-token",
      enabled: true,
    });
    cfg = await readModelsConfig();
    expect(cfg.providers.custom.api).toBe("anthropic-messages");
    expect(cfg.providers.custom.authHeader).toBe(true);
    expect(cfg.providers.custom.models[0].compat).toEqual({
      supportsEagerToolInputStreaming: false,
      allowEmptySignature: true,
      supportsMessageThreads: false,
    });

    const serverEdit = evaluateSaveProviderPolicy({ id: SERVER_PROVIDER_ID, providerKind: "openai" }, {});
    expect(serverEdit.ok).toBe(false);
    if (!serverEdit.ok) {
      expect(serverEdit.code).toBe("SERVER_PROVIDER_READONLY");
    }
    expect(() => assertDeleteProviderAllowed(SERVER_PROVIDER_ID)).toThrow();
    expect(() => assertModelMutationAllowed(SERVER_PROVIDER_ID)).toThrow();
  });

  it("syncs server models into local cache and registers app-server without user API key", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "app-server-catalog-"));
    tempDirs.push(dir);
    const state = createDefaultAgentHostState();
    const registered: Array<{ name: string; config: Record<string, unknown> }> = [];
    state.modelRuntime = {
      registerProvider: (name: string, config: Record<string, unknown>) => {
        registered.push({ name, config });
      },
    } as unknown as ModelRuntime;

    installServerCatalog({ state, ninsorAgentHome: () => dir });
    process.env.APP_SERVER_MODELS_URL = "https://models.app.example/v1/models";

    const fakeFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          label: "App Cloud",
          baseUrl: "https://gateway.app.example/v1",
          models: [
            { id: "app/coder-fast", name: "App Coder Fast", reasoning: true, contextWindow: 128000 },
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
    expect(cached?.models[0]?.id).toBe("app/coder-fast");
    expect(state.providerRegistry.has(SERVER_PROVIDER_ID)).toBe(true);
  });

  it("registers commercial catalog fallback with resolved baseUrl, skips unsellable models, and preserves registry across bootstrap", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "app-commercial-catalog-"));
    tempDirs.push(dir);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: {} }), "utf8");

    const state = createDefaultAgentHostState();
    const registered: Array<{ name: string; config: Record<string, unknown> }> = [];
    const unregistered: string[] = [];
    state.modelRuntime = {
      registerProvider: (name: string, config: Record<string, unknown>) => {
        registered.push({ name, config });
      },
      unregisterProvider: (name: string) => {
        unregistered.push(name);
      },
    } as unknown as ModelRuntime;

    delete process.env.APP_SERVER_MODELS_URL;
    process.env.APP_CASDOOR_RESOURCE_API_URL = "https://resources.app.example";
    vi.spyOn(casdoorAuth, "getAccessToken").mockReturnValue("token-initial");
    vi.spyOn(casdoorResources, "getCommercialModelCatalog").mockResolvedValue({
      capabilitySource: "gateway-config",
      pricingSource: "gateway-pricing",
      generatedAt: "2026-12-07T00:00:00Z",
      models: [
        {
          id: "app/pro",
          sellable: true,
          capabilities: {},
          pricing: {
            model: "app/pro",
            inputPointsPerThousand: 1,
            outputPointsPerThousand: 2,
            minimumPoints: 1,
            updatedAt: "2026-12-07T00:00:00Z",
          },
        },
        {
          id: "app/retired",
          sellable: false,
          capabilities: {},
          pricing: {
            model: "app/retired",
            inputPointsPerThousand: 1,
            outputPointsPerThousand: 2,
            minimumPoints: 1,
            updatedAt: "2026-12-07T00:00:00Z",
          },
        },
      ],
    });

    state.providerRegistry.clear();
    installModelConfig({ state, ninsorAgentHome: () => dir });
    installServerCatalog({ state, ninsorAgentHome: () => dir });

    const result = await syncServerModelsCatalog();
    expect(result.ok).toBe(true);
    expect(result.modelsCount).toBe(1);
    expect(registered).toHaveLength(1);
    expect(registered[0]!.name).toBe(SERVER_PROVIDER_ID);
    expect(registered[0]!.config.baseUrl).toBe("https://resources.app.example/v1");
    expect(registered[0]!.config.apiKey).toBe("token-initial");
    expect((registered[0]!.config.models as Array<{ id: string }>).map((m) => m.id)).toEqual(["app/pro"]);
    expect(state.providerRegistry.has(SERVER_PROVIDER_ID)).toBe(true);

    registered.length = 0;
    await hydrateCachedServerCatalog(state.modelRuntime);
    expect(registered[0]!.config.baseUrl).toBe("https://resources.app.example/v1");

    // Primary lifecycle listener and additive subscriber both receive notifications
    let primaryCount = 0;
    casdoorAuth.setStatusListener(() => {
      primaryCount += 1;
    });
    (casdoorAuth as unknown as { notifyStatusChange: (kind: string) => void }).notifyStatusChange("logout");
    expect(primaryCount).toBe(1);
    expect(unregistered).toEqual([SERVER_PROVIDER_ID]);
    expect(state.providerRegistry.has(SERVER_PROVIDER_ID)).toBe(false);
  });
});
