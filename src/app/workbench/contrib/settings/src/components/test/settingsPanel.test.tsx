// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveAgentsSubTab,
  resolveSettingsTab,
  SETTINGS_ABOUT_TAB,
  SETTINGS_PRIMARY_TABS,
} from "../../controller/settingsNav";
import {
  getConversationDensity,
  getFontSize,
  initializeSettingsPreferences,
  listDismissedDialogKeys,
  resetDismissedDialogs,
  setConversationDensity,
  setFontSize,
} from "../../controller/settingsPreferences";
import { SettingsPanel } from "../SettingsPanel";

vi.mock("@app/nls", () => ({
  localize: (_key: string, fallback: string, ...args: unknown[]) =>
    fallback.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? "")),
}));

vi.mock("@app/platform/appVersion", () => ({
  APP_BRAND_NAME: "Ninsor",
  APP_VERSION: "0.16.0",
}));

vi.mock("@app/platform/electronApi", () => ({
  confirm: vi.fn(async () => true),
  invoke: vi.fn(async () => ({ path: "/tmp/app", isOverridden: false })),
  listen: vi.fn(async () => () => undefined),
}));

vi.mock("@/lib/runtime/rendererPluginRuntime", () => ({
  useRendererContributions: () => [],
  useRendererSlot: () => [],
}));

vi.mock("@/lib/casdoor/casdoorClient", () => ({
  casdoorWorkbenchSummary: vi.fn(async () => ({ status: "signed_out" })),
  casdoorStatus: vi.fn(async () => null),
  casdoorLoginCapabilities: vi.fn(async () => null),
  casdoorGetCredits: vi.fn(async () => null),
  casdoorListCreditLedger: vi.fn(async () => []),
  casdoorGetAiCapabilities: vi.fn(async () => null),
  casdoorGetCommercialModelCatalog: vi.fn(async () => null),
  casdoorLogin: vi.fn(async () => undefined),
  casdoorRefresh: vi.fn(async () => undefined),
  casdoorLogout: vi.fn(async () => undefined),
  casdoorSelectTenant: vi.fn(async () => undefined),
  casdoorOpenManagement: vi.fn(async () => undefined),
  casdoorSaveConfig: vi.fn(async () => undefined),
}));

vi.mock("@app/contract/ninsorAgentClient", () => {
  const defaultRuntimeCfg = {
    chatTextSize: "default",
    submitWithCtrlEnter: false,
    newMessageBehavior: "queue",
    queuedManualBehavior: "interrupt",
    codeBlockWordWrap: false,
    agentAutocomplete: true,
    autoApproveModeTransitions: false,
    includeThirdPartyConfigs: true,
    webSearchEnabled: true,
    autoAcceptWebSearch: false,
    webFetchEnabled: true,
    waitForMcpAuth: true,
    runMode: "auto_review",
    readAccess: "system",
    fileDeletionProtection: false,
    externalFileProtection: true,
    allowlists: { shell: [], mcp: [], fetch: [], read: [] },
    inlineDiffs: false,
    autoFormatOnFinish: false,
    legacyTerminalTool: false,
    toolbarOnSelection: true,
    themedDiffBackgrounds: true,
    terminalHint: false,
    postEditDiagnostics: true,
    loopBreakerEnabled: true,
    loopBreakerMaxRepeats: 3,
    secretScrubberEnabled: true,
    preMutationCheckpoints: true,
    maxSubagentConcurrency: 4,
    compactionThreshold: 80,
    maxWorktrees: 25,
    maxWorktreeSizeGb: 50,
    autoPruneWorktrees: true,
    reviewProvider: "github",
    prLinkDestination: "in_app",
    autoReviewOnCommit: false,
    reviewIncludeSubmodules: true,
    reviewIncludeUntracked: true,
    reviewApproach: "quick",
    commitAttribution: true,
    prAttribution: true,
    branchPrefix: "app/",
    protectMainBranch: true,
    blockForcePush: true,
    browserAutomationMode: "external",
    browserProtection: false,
    openLocalLinksInBrowser: true,
    httpMode: "http2",
    proxyUrl: "",
    tabEnabled: true,
    tabDelayMs: 120,
    tabModel: "",
    indexForInstantGrep: true,
    hierarchicalIgnore: true,
    ignoreSymlinks: false,
    autoShieldSensitiveFiles: true,
    autoRepoMap: true,
    customSecretPatterns: [],
    voiceChatEnabled: true,
    voiceName: "",
    voiceSpeed: 1,
    voiceLanguage: "auto",
    voiceMicDeviceId: "default",
    voiceSubmitKeywords: ["submit"],
    voiceAutoRead: false,
    voiceSkipCodeBlocks: true,
    voiceSpeakerButtonEnabled: true,
    chimeMuted: false,
    chimeVolume: 0.6,
    chimeTaskSent: true,
    chimeResultArrives: true,
    chimeNeedsDecision: true,
    chimeError: true,
    maxCheckpoints: 30,
    autoVerifyTypes: false,
    autoVerifyTests: false,
    autoVerifyLint: false,
    verifyMaxRetries: 2,
    architectEditorEnabled: false,
    editorModelId: "",
    localOnlyMode: false,
    computerUseCursorTheme: "ninsorAgent",
  };
  return {
    agentRuntimeConfigGet: vi.fn(async () => defaultRuntimeCfg),
    agentRuntimeConfigUpdate: vi.fn(async (patch: Record<string, unknown>) => ({ ...defaultRuntimeCfg, ...patch })),
    agentSlotList: vi.fn(async () => [
      {
        id: "builtin",
        name: "Built-in Coding Agent",
        version: "1.0.0",
        kind: "builtin",
        capabilities: { streaming: true, tools: true, subagents: true, reasoning: true },
      },
    ]),
    agentSlotSelect: vi.fn(async (providerId: string | null) => ({
      activeProviderId: providerId,
      activeDescriptor: null,
      status: providerId ? "ready" : "disabled",
      availableProviders: [],
    })),
    agentSlotSnapshot: vi.fn(async () => ({
      activeProviderId: "builtin",
      activeDescriptor: null,
      status: "ready",
      availableProviders: [],
    })),
    agentsDefaultsGet: vi.fn(async () => ({ defaultModel: "", defaultPermission: "", defaultThinkingLevel: "medium" })),
    agentsDefaultsSave: vi.fn(async () => undefined),
    agentsList: vi.fn(async () => []),
    commandsList: vi.fn(async () => []),
    flattenModels: () => [],
    gitOriginInfo: vi.fn(async () => ({ hasRemote: false, remoteUrl: null, webUrl: null })),
    internalReload: vi.fn(async () => undefined),
    mcpList: vi.fn(async () => []),
    netRequiredDomains: vi.fn(async () => []),
    netRunDiagnostics: vi.fn(async () => ({ checkedAt: "", httpMode: "http2", proxyUrl: "", checks: [] })),
    onDefaultsChanged: vi.fn(async () => () => undefined),
    openPath: vi.fn(async () => undefined),
    openUrl: vi.fn(async () => undefined),
    permissionList: vi.fn(async () => []),
    ninsorAgentAuthStatus: vi.fn(async () => null),
    ninsorAgentGetExecutionScope: vi.fn(async () => "ask"),
    ninsorAgentSetExecutionScope: vi.fn(async (s: string) => s),
    providersBenchmark: vi.fn(async () => ({ ok: true, providerId: "openai", ttftMs: 42, totalMs: 50, checkedAt: "" })),
    providersList: vi.fn(async () => ({ providers: [], models: [] })),
    providersPolicy: vi.fn(async () => null),
    providersSaveModel: vi.fn(async () => undefined),
    providersSaveProvider: vi.fn(async () => undefined),
    providersDeleteModel: vi.fn(async () => undefined),
    providersDeleteProvider: vi.fn(async () => undefined),
    providersSyncServer: vi.fn(async () => ({ providers: [], models: [] })),
    providersToggleModel: vi.fn(async () => undefined),
    settingsExportBundle: vi.fn(async () => ({ version: 1 })),
    settingsImportBundle: vi.fn(async () => ({ imported: true })),
    skillsList: vi.fn(async () => []),
    useAgentRuntimeConfig: () => defaultRuntimeCfg,
    workspaceIgnoreFiles: vi.fn(async () => ({ cwd: "", included: [], excluded: [] })),
    workspaceIgnoreRead: vi.fn(async () => ({ path: "", content: "" })),
    workspaceIgnoreTest: vi.fn(async () => ({ path: "", ignored: false, reason: "" })),
    workspaceIgnoreWrite: vi.fn(async () => ({ path: "", saved: true })),
    worktreesList: vi.fn(async () => ({ cwd: "", entries: [], totalSizeBytes: 0, managedCount: 0 })),
    worktreesPrune: vi.fn(async () => ({ prunedPaths: [], skippedDirtyCount: 0, summary: { cwd: "", entries: [], totalSizeBytes: 0, managedCount: 0 } })),
    worktreesRemove: vi.fn(async () => ({ removed: true })),
  };
});

vi.mock("@app/theme/client", () => ({
  ThemePicker: () => <div data-testid="mock-theme-picker">Theme</div>,
}));

vi.mock("@app/theme", () => ({
  DENSITY_LABELS: { compact: "Compact", standard: "Standard", relaxed: "Relaxed" },
  getDensity: () => "standard",
  setDensity: vi.fn(),
  getReduceMotion: () => false,
  setReduceMotion: vi.fn(),
}));

vi.mock("@app/locale/client", () => ({
  LanguagePicker: () => <div data-testid="mock-language-picker">English</div>,
  useLocale: () => ({ t: (k: string) => k }),
  useLocaleName: () => "en",
}));

vi.mock("@app/runtime/client", () => ({
  SlotOutlet: ({ fallback }: { fallback: React.ReactNode }) => <>{fallback}</>,
  useSlotComponents: () => [],
  microkernelSnapshot: () => ({
    snapshotRows: 0,
    emptySlots: [],
    packages: [],
    failedPackages: 0,
    slots: [],
  }),
}));

vi.mock("@app/shared/useAgentPaths", () => ({
  useAgentPaths: () => ({ home: "/home/.ninsor", sessions: "/home/.ninsor/sessions", auth: "/home/.ninsor/auth.json", agents: "/home/.ninsor/agents", mcpConfig: "/home/.ninsor/mcp.json", resolved: true }),
}));

vi.mock("@app/workbench", () => ({
  RendererContributionCard: () => null,
  RendererSlotView: () => null,
}));

vi.mock("@app/billing", () => ({
  BillingPanel: () => null,
  CreditPricingPanel: () => null,
  CreditReconciliationPanel: () => null,
  CreditWalletPanel: () => null,
}));

vi.mock("@app/account", () => ({
  AccountLinkingPanel: () => null,
  GatewayHealthPanel: () => null,
  SessionManagementPanel: () => null,
  TenantMembersPanel: () => null,
  TenantPolicyPanel: () => null,
  TokenIntrospectionPanel: () => null,
  WebhookSubscriptionPanel: () => null,
}));

vi.mock("@app/mcp", () => ({
  AppPluginPanel: () => null,
  PluginsPanel: () => null,
  ResourceCatalogPanel: () => null,
}));

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

describe("Settings redesign navigation, search, preferences, and modular cleanup", () => {
  afterEach(cleanup);

  beforeEach(() => {
    window.localStorage.clear();
  });

  it("removes monolithic SettingsSections.tsx and temp test provider artifacts and preserves clean sidebar order", () => {
    expect(existsSync(resolve(HERE, "SettingsSections.tsx"))).toBe(false);
    expect(existsSync(resolve(HERE, "ImportModelsInline.tsx"))).toBe(false);
    expect(
      existsSync(
        resolve(HERE, "../../../../../platform/agent/node/extensions/testProviders.ts"),
      ),
    ).toBe(false);
    expect(existsSync(resolve(HERE, "AccountSettingsPage.tsx"))).toBe(false);
    expect(SETTINGS_PRIMARY_TABS.map((t) => t.id)).toEqual([
      "general",
      "shortcuts",
      "model",
      "agents",
      "code",
      "git",
      "browser",
      "voice",
    ]);
    expect(SETTINGS_ABOUT_TAB.id).toBe("about");
    expect(SETTINGS_ABOUT_TAB.label).toBe("About Ninsor");
  });

  it("maps legacy SectionId values cleanly to canonical tabs and sub-tabs", () => {
    expect(resolveSettingsTab("personalize")).toBe("general");
    expect(resolveSettingsTab("shortcuts")).toBe("shortcuts");
    expect(resolveSettingsTab("security")).toBe("agents");
    expect(resolveAgentsSubTab("audit")).toBe("audit");
    expect(resolveSettingsTab("help")).toBe("about");
  });

  it("persists typography scale, conversation density, and dismissed dialog resets", () => {
    setFontSize(15);
    expect(getFontSize()).toBe(15);
    expect(document.documentElement.style.getPropertyValue("--app-font-size")).toBe("15px");
    expect(document.body.style.fontSize).toBe("");
    expect(setFontSize(9)).toBe(11);
    expect(setFontSize(22)).toBe(18);
    expect(document.documentElement.style.getPropertyValue("--app-font-size")).toBe("18px");

    const stylesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../browser/styles");
    const globalsCss = readFileSync(resolve(stylesDir, "globals.css"), "utf8");
    const baseCss = readFileSync(resolve(stylesDir, "base.css"), "utf8");
    const mediaStyleCss = readFileSync(resolve(stylesDir, "../media/style.css"), "utf8");
    expect(globalsCss).toContain("--wb-font-size-base: calc(var(--app-font-size, 13px) * var(--wb-rem-scale, 1));");
    expect(baseCss).toContain("font-size: var(--wb-font-size-base);");
    expect(mediaStyleCss).toContain("font-size: var(--wb-font-size-base);");

    setConversationDensity("compact");
    initializeSettingsPreferences();
    expect(getConversationDensity()).toBe("compact");
    expect(document.documentElement.dataset.conversationDensity).toBe("compact");

    window.localStorage.setItem("app.dismissed.warn1", "1");
    expect(listDismissedDialogKeys()).toContain("app.dismissed.warn1");
    expect(resetDismissedDialogs()).toBe(1);
    expect(listDismissedDialogKeys()).toHaveLength(0);
  });

  it("renders sidebar order, filters settings via search, removes Agent/Editor layout toggle, and switches tabs cleanly", () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="general" />);

    const navButtons = screen.getAllByTestId(/^settings-nav-/);
    expect(navButtons.map((b) => b.getAttribute("data-testid"))).toEqual([
      "settings-nav-general",
      "settings-nav-shortcuts",
      "settings-nav-model",
      "settings-nav-agents",
      "settings-nav-code",
      "settings-nav-git",
      "settings-nav-browser",
      "settings-nav-voice",
      "settings-nav-about",
    ]);

    expect(screen.getByTestId("settings-page-general")).toBeTruthy();
    expect(screen.queryByTestId("layout-option-agent")).toBeNull();
    expect(screen.queryByTestId("layout-option-editor")).toBeNull();

    fireEvent.click(screen.getByTestId("conversation-density-select"));
    fireEvent.click(screen.getByRole("option", { name: "Compact" }));
    expect(getConversationDensity()).toBe("compact");

    const search = screen.getByTestId("settings-search-input");
    fireEvent.change(search, { target: { value: "externalBrowser" } });
    expect(screen.getByTestId("settings-search-results")).toBeTruthy();

    const openButtons = screen.getAllByRole("button", { name: "Open" });
    fireEvent.click(openButtons[0]);
    expect(screen.getByTestId("settings-page-agents")).toBeTruthy();

    fireEvent.click(screen.getByTestId("settings-nav-model"));
    expect(screen.getByTestId("settings-page-models")).toBeTruthy();
    expect(screen.queryByText(/Test Only/i)).toBeNull();
    expect(screen.queryByText(/SandBase/i)).toBeNull();

    fireEvent.click(screen.getByTestId("settings-nav-about"));
    expect(screen.getByTestId("settings-page-about")).toBeTruthy();

    fireEvent.click(screen.getByTestId("settings-nav-code"));
    expect(screen.getByTestId("settings-page-code")).toBeTruthy();

    fireEvent.click(screen.getByTestId("settings-nav-git"));
    expect(screen.getByTestId("settings-page-git")).toBeTruthy();

    fireEvent.click(screen.getByTestId("settings-nav-browser"));
    expect(screen.getByTestId("settings-page-browser")).toBeTruthy();

    fireEvent.click(screen.getByTestId("settings-nav-voice"));
    expect(screen.getByTestId("settings-page-voice")).toBeTruthy();

    fireEvent.click(screen.getByTestId("settings-nav-shortcuts"));
    expect(screen.getByTestId("settings-page-shortcuts")).toBeTruthy();
    expect(
      screen.getByTestId("settings-page-shortcuts").querySelector(".settings-section__desc"),
    ).toBeTruthy();
    expect(screen.getByTestId("shortcuts-refresh-btn")).toBeTruthy();
    expect(screen.queryByTestId("shortcuts-match-count")).toBeNull();
    const shortcutSearch = screen.getByTestId("shortcuts-search-input");
    fireEvent.change(shortcutSearch, { target: { value: "New Chat" } });
    expect(screen.getByTestId("shortcut-row-workbench.action.newChat")).toBeTruthy();
    fireEvent.change(shortcutSearch, { target: { value: "" } });

    const stylesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../browser/styles");
    const globalsCss = readFileSync(resolve(stylesDir, "globals.css"), "utf8");
    const settingsCss = readFileSync(resolve(stylesDir, "settings.css"), "utf8");
    const homeCss = readFileSync(resolve(stylesDir, "home.css"), "utf8");
    expect(globalsCss).toContain("--wb-toggle-track-off:");
    expect(globalsCss).toContain("--wb-toggle-thumb-on:");
    expect(settingsCss).toContain("transform: translate3d(0, -50%, 0);");
    expect(settingsCss).toContain("padding-left: max(0px, calc((100% - 1120px) / 2));");
    expect(settingsCss).toContain("max-width: 846px;");
    expect(homeCss).toContain("transform: translate3d(12px, -50%, 0);");

    const navDescTargets = [
      ["settings-nav-general", "settings-page-general"],
      ["settings-nav-model", "settings-page-models"],
      ["settings-nav-code", "settings-page-code"],
      ["settings-nav-git", "settings-page-git"],
      ["settings-nav-browser", "settings-page-browser"],
      ["settings-nav-voice", "settings-page-voice"],
      ["settings-nav-about", "settings-page-about"],
      ["settings-nav-agents", "settings-page-agents"],
    ] as const;
    for (const [navId, pageId] of navDescTargets) {
      fireEvent.click(screen.getByTestId(navId));
      const page = screen.getByTestId(pageId);
      expect(page.querySelector(".settings-section__desc")).toBeTruthy();
    }

    fireEvent.click(screen.getByTestId("settings-nav-agents"));
    expect(screen.getByTestId("settings-page-agents")).toBeTruthy();
    expect(screen.getByTestId("max-worktrees-val").textContent).toBe("25");
    expect(screen.getByTestId("max-worktree-size-val").textContent).toBe("50");
    expect(screen.getByTestId("agent-chat-text-size")).toBeTruthy();
    expect(screen.getByTestId("agent-run-mode")).toBeTruthy();
    expect(screen.getByTestId("agent-loop-breaker")).toBeTruthy();
    expect(screen.getByTestId("agent-local-only-mode")).toBeTruthy();
    expect(screen.getByTestId("agent-compaction-threshold")).toBeTruthy();

    fireEvent.click(screen.getByTestId("agent-allowlists-toggle"));
    expect(screen.getByTestId("agent-allowlists-panel")).toBeTruthy();
  });
});
