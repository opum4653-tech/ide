// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  resolveAccountSubTab,
  resolveAgentsSubTab,
  resolveSettingsTab,
  SETTINGS_ABOUT_TAB,
  SETTINGS_PRIMARY_TABS,
} from "../controller/settingsNav";
import {
  getConversationDensity,
  getFontSize,
  initializeSettingsPreferences,
  listDismissedDialogKeys,
  resetDismissedDialogs,
  setConversationDensity,
  setFontSize,
} from "../controller/settingsPreferences";
import { SettingsPanel } from "./SettingsPanel";

vi.mock("@ninide/nls", () => ({
  localize: (_key: string, fallback: string, ...args: unknown[]) =>
    fallback.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? "")),
}));

vi.mock("@ninide/platform/app-version", () => ({
  APP_BRAND_NAME: "NinIDE",
  APP_VERSION: "0.16.0",
}));

vi.mock("@ninide/platform/electron-api", () => ({
  confirm: vi.fn(async () => true),
  invoke: vi.fn(async () => ({ path: "/tmp/ninide", isOverridden: false })),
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

vi.mock("@ninide/ui-contract/pi-client", () => {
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
  };
  return {
    agentRuntimeConfigGet: vi.fn(async () => defaultRuntimeCfg),
    agentRuntimeConfigUpdate: vi.fn(async (patch: Record<string, unknown>) => ({ ...defaultRuntimeCfg, ...patch })),
    agentsDefaultsGet: vi.fn(async () => ({ defaultModel: "", defaultPermission: "" })),
    agentsDefaultsSave: vi.fn(async () => undefined),
    agentsList: vi.fn(async () => []),
    commandsList: vi.fn(async () => []),
    flattenModels: () => [],
    internalReload: vi.fn(async () => undefined),
    mcpList: vi.fn(async () => []),
    permissionList: vi.fn(async () => []),
    piAuthStatus: vi.fn(async () => null),
    piGetExecutionScope: vi.fn(async () => "ask"),
    piSetExecutionScope: vi.fn(async (s: string) => s),
    providersList: vi.fn(async () => ({ providers: [], models: [] })),
    providersPolicy: vi.fn(async () => null),
    providersSyncServer: vi.fn(async () => ({ providers: [], models: [] })),
    skillsList: vi.fn(async () => []),
    useAgentRuntimeConfig: () => defaultRuntimeCfg,
  };
});

vi.mock("@ninide/ui-theme/client", () => ({
  ThemePicker: () => <div data-testid="mock-theme-picker">Theme</div>,
}));

vi.mock("@ninide/ui-theme", () => ({
  DENSITY_LABELS: { compact: "Compact", standard: "Standard", relaxed: "Relaxed" },
  getDensity: () => "standard",
  setDensity: vi.fn(),
  getReduceMotion: () => false,
  setReduceMotion: vi.fn(),
}));

vi.mock("@ninide/ui-locale/client", () => ({
  LanguagePicker: () => <div data-testid="mock-language-picker">English</div>,
  useLocale: () => ({ t: (k: string) => k }),
  useLocaleName: () => "en",
}));

vi.mock("@ninide/ui-runtime/client", () => ({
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

vi.mock("@ninide/ui-shared/use-agent-paths", () => ({
  useAgentPaths: () => ({ home: "/home/.ninide", sessions: "/home/.ninide/sessions", auth: "/home/.ninide/auth.json", agents: "/home/.ninide/agents", mcpConfig: "/home/.ninide/mcp.json", resolved: true }),
}));

vi.mock("@ninide/ui-workbench", () => ({
  RendererContributionCard: () => null,
  RendererSlotView: () => null,
}));

vi.mock("@ninide/ui-billing", () => ({
  BillingPanel: () => null,
  CreditPricingPanel: () => null,
  CreditReconciliationPanel: () => null,
  CreditWalletPanel: () => null,
}));

vi.mock("@ninide/ui-account", () => ({
  AccountLinkingPanel: () => null,
  GatewayHealthPanel: () => null,
  SessionManagementPanel: () => null,
  TenantMembersPanel: () => null,
  TenantPolicyPanel: () => null,
  TokenIntrospectionPanel: () => null,
  WebhookSubscriptionPanel: () => null,
}));

vi.mock("@ninide/ui-mcp", () => ({
  NinIDEPluginPanel: () => null,
  PluginsPanel: () => null,
  ResourceCatalogPanel: () => null,
}));

const HERE = dirname(fileURLToPath(import.meta.url));

describe("Settings redesign navigation, search, preferences, and modular cleanup", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("removes monolithic SettingsSections.tsx and temp test provider artifacts and preserves clean 5-tab sidebar order", () => {
    expect(existsSync(resolve(HERE, "SettingsSections.tsx"))).toBe(false);
    expect(existsSync(resolve(HERE, "ImportModelsInline.tsx"))).toBe(false);
    expect(
      existsSync(
        resolve(HERE, "../../../../../code/electronMain/host/pi/testProviders.ts"),
      ),
    ).toBe(false);
    expect(SETTINGS_PRIMARY_TABS.map((t) => t.id)).toEqual([
      "general",
      "account",
      "model",
      "agents",
    ]);
    expect(SETTINGS_ABOUT_TAB.id).toBe("about");
    expect(SETTINGS_ABOUT_TAB.label).toBe("About NinIDE");
  });

  it("maps legacy SectionId values cleanly to canonical tabs and sub-tabs", () => {
    expect(resolveSettingsTab("personalize")).toBe("general");
    expect(resolveSettingsTab("billing")).toBe("account");
    expect(resolveAccountSubTab("sessions")).toBe("sessions");
    expect(resolveSettingsTab("security")).toBe("agents");
    expect(resolveAgentsSubTab("audit")).toBe("audit");
    expect(resolveSettingsTab("help")).toBe("about");
  });

  it("persists typography scale, conversation density, and dismissed dialog resets", () => {
    setFontSize(15);
    expect(getFontSize()).toBe(15);
    setConversationDensity("compact");
    initializeSettingsPreferences();
    expect(getConversationDensity()).toBe("compact");
    expect(document.documentElement.dataset.conversationDensity).toBe("compact");

    window.localStorage.setItem("ninide.dismissed.warn1", "1");
    expect(listDismissedDialogKeys()).toContain("ninide.dismissed.warn1");
    expect(resetDismissedDialogs()).toBe(1);
    expect(listDismissedDialogKeys()).toHaveLength(0);
  });

  it("renders sidebar order, filters settings via search, removes Agent/Editor layout toggle, and switches tabs cleanly", () => {
    render(<SettingsPanel open={true} onClose={vi.fn()} initialSection="general" />);

    const navButtons = screen.getAllByTestId(/^settings-nav-/);
    expect(navButtons.map((b) => b.getAttribute("data-testid"))).toEqual([
      "settings-nav-general",
      "settings-nav-account",
      "settings-nav-model",
      "settings-nav-agents",
      "settings-nav-about",
    ]);

    expect(screen.getByTestId("settings-page-general")).toBeTruthy();
    expect(screen.queryByTestId("layout-option-agent")).toBeNull();
    expect(screen.queryByTestId("layout-option-editor")).toBeNull();

    fireEvent.change(screen.getByTestId("conversation-density-select"), {
      target: { value: "compact" },
    });
    expect(getConversationDensity()).toBe("compact");

    const search = screen.getByTestId("settings-search-input");
    fireEvent.change(search, { target: { value: "browserAgent" } });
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

    fireEvent.click(screen.getByTestId("settings-nav-agents"));
    expect(screen.getByTestId("settings-page-agents")).toBeTruthy();
    expect(screen.getByTestId("agent-chat-text-size")).toBeTruthy();
    expect(screen.getByTestId("agent-run-mode")).toBeTruthy();
    expect(screen.getByTestId("agent-loop-breaker")).toBeTruthy();
    expect(screen.getByTestId("agent-compaction-threshold")).toBeTruthy();

    fireEvent.click(screen.getByTestId("agent-allowlists-toggle"));
    expect(screen.getByTestId("agent-allowlists-panel")).toBeTruthy();
  });
});
