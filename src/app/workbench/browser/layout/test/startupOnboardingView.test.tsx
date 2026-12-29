// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PermissionMode } from "@app/contract/ninsorAgentClient";
import { invoke } from "@app/platform/electronApi";
import { TitleBar } from "@app/shell";
import type { AgentDefaults } from "@app/sharedTypes";
import { useSplitPaneStore } from "../splitPaneController";
import { StartupBrandHeader } from "../StartupBrandHeader";
import { StartupSetup } from "../StartupSetup";
import { StartupWelcome } from "../StartupWelcome";

interface MockRuntimeConfig {
  runMode: "auto_review" | "ask" | "full_access";
  tabEnabled: boolean;
  tabDelayMs: number;
  voiceChatEnabled: boolean;
  liveVoiceEnabled: boolean;
  browserAutomationMode: "off" | "external";
  postEditDiagnostics: boolean;
  preMutationCheckpoints: boolean;
  indexForInstantGrep: boolean;
  autoShieldSensitiveFiles: boolean;
}

const DEFAULT_MOCK_RUNTIME: MockRuntimeConfig = {
  runMode: "auto_review",
  tabEnabled: true,
  tabDelayMs: 120,
  voiceChatEnabled: true,
  liveVoiceEnabled: true,
  browserAutomationMode: "off",
  postEditDiagnostics: true,
  preMutationCheckpoints: true,
  indexForInstantGrep: true,
  autoShieldSensitiveFiles: true,
};

const mockRuntimeHolder = vi.hoisted((): { config: MockRuntimeConfig } => ({
  config: {
    runMode: "auto_review",
    tabEnabled: true,
    tabDelayMs: 120,
    voiceChatEnabled: true,
    liveVoiceEnabled: true,
    browserAutomationMode: "off",
    postEditDiagnostics: true,
    preMutationCheckpoints: true,
    indexForInstantGrep: true,
    autoShieldSensitiveFiles: true,
  },
}));

const mockAgentClient = vi.hoisted(() => ({
  agentRuntimeConfigGet: vi.fn(),
  agentRuntimeConfigUpdate: vi.fn(async (patch: Partial<MockRuntimeConfig>): Promise<MockRuntimeConfig> => {
    Object.assign(mockRuntimeHolder.config, patch);
    return mockRuntimeHolder.config;
  }),
  agentsDefaultsGet: vi.fn(),
  agentsDefaultsSave: vi.fn(async (next: AgentDefaults): Promise<AgentDefaults> => next),
  permissionModeGet: vi.fn(async (): Promise<PermissionMode> => "agent"),
  permissionModeSet: vi.fn(async (mode: PermissionMode): Promise<PermissionMode> => mode),
  providersList: vi.fn(async () => []),
  flattenModels: vi.fn(() => ["model-a", "model-b"]),
  onDefaultsChanged: vi.fn(async () => () => {}),
}));

vi.mock("@app/platform/electronApi", () => ({
  invoke: vi.fn(async () => undefined),
}));
vi.mock("@app/contract/ninsorAgentClient", () => ({
  agentRuntimeConfigGet: mockAgentClient.agentRuntimeConfigGet,
  agentRuntimeConfigUpdate: mockAgentClient.agentRuntimeConfigUpdate,
  agentsDefaultsGet: mockAgentClient.agentsDefaultsGet,
  agentsDefaultsSave: mockAgentClient.agentsDefaultsSave,
  flattenModels: mockAgentClient.flattenModels,
  onDefaultsChanged: mockAgentClient.onDefaultsChanged,
  permissionModeGet: mockAgentClient.permissionModeGet,
  permissionModeSet: mockAgentClient.permissionModeSet,
  providersList: mockAgentClient.providersList,
  useAgentRuntimeConfig: () => mockRuntimeHolder.config,
}));
vi.mock("@app/locale/client", () => ({ LanguagePicker: () => <div data-testid="mock-language-picker" /> }));
vi.mock("@app/theme/client", () => ({ ThemePicker: () => <div data-testid="mock-theme-picker" /> }));

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  useSplitPaneStore.getState().resetSinglePane(null);
  mockRuntimeHolder.config = { ...DEFAULT_MOCK_RUNTIME };
  mockAgentClient.agentRuntimeConfigGet.mockResolvedValue(mockRuntimeHolder.config);
  mockAgentClient.agentsDefaultsGet.mockResolvedValue({
    defaultModel: "",
    defaultThinkingLevel: "medium",
    autoModeEnabled: false,
    autoModeStrategy: "balanced",
    defaultPermission: "agent",
  });
  mockAgentClient.permissionModeGet.mockResolvedValue("agent");
  mockAgentClient.providersList.mockResolvedValue([]);
  mockAgentClient.flattenModels.mockReturnValue(["model-a", "model-b"]);
});

describe("startup onboarding views", () => {
  it("shows 4-pillar skeleton cards while hydrating and renders 4 unified Ninsor settings-group cards with no external strips or Back", async () => {
    let resolveDefaults!: (value: AgentDefaults) => void;
    mockAgentClient.agentsDefaultsGet.mockImplementationOnce(
      () =>
        new Promise<AgentDefaults>((resolve) => {
          resolveDefaults = resolve;
        }),
    );

    const onOpenSettingsSection = vi.fn();
    const onComplete = vi.fn();
    render(
      <StartupSetup
        runtime={{ init: { ok: true } as never, initError: null }}
        onOpenSettingsSection={onOpenSettingsSection}
        onComplete={onComplete}
      />,
    );

    expect(screen.getByRole("status", { name: "Loading setup controls" })).toBeTruthy();
    expect(screen.queryByTestId("startup-setup-cards")).toBeNull();

    resolveDefaults({
      defaultModel: "model-a",
      defaultThinkingLevel: "high",
      autoModeEnabled: true,
      autoModeStrategy: "balanced",
      defaultPermission: "agent",
    });

    await waitFor(() => expect(screen.getByTestId("startup-setup-cards")).toBeTruthy());
    expect(screen.queryByRole("status", { name: "Loading setup controls" })).toBeNull();

    // No Sign In/Up, no Back button, and no transcript import inside Setup page body
    expect(screen.queryByRole("button", { name: "Sign In" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign Up" })).toBeNull();
    expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
    expect(screen.queryByText(/Import transcript/i)).toBeNull();
    expect(screen.queryByTestId("startup-setup-preferences")).toBeNull();

    // Centered brand header + 4 native settings-group cards
    const header = screen.getByTestId("startup-brand-header");
    expect(header.classList.contains("startup-welcome__hero--centered")).toBe(true);

    const appearanceCard = screen.getByTestId("startup-card-appearance");
    const brainCard = screen.getByTestId("startup-card-brain");
    const modelsCard = screen.getByTestId("startup-card-models");
    const workspaceCard = screen.getByTestId("startup-card-workspace");

    expect(appearanceCard.classList.contains("settings-group")).toBe(true);
    expect(brainCard.classList.contains("settings-group")).toBe(true);
    expect(modelsCard.classList.contains("settings-group")).toBe(true);
    expect(workspaceCard.classList.contains("settings-group")).toBe(true);

    // Preferences and SDK/Models status live strictly inside their cards
    expect(appearanceCard.querySelector('[data-testid="mock-theme-picker"]')).not.toBeNull();
    expect(appearanceCard.querySelector('[data-testid="mock-language-picker"]')).not.toBeNull();
    expect(modelsCard.querySelector('[data-testid="startup-sdk-status"]')?.textContent).toContain(
      "Agent SDK Ready",
    );
    expect(modelsCard.textContent).toContain("2 Active Models");

    fireEvent.click(screen.getByTestId("startup-setup-continue"));
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("wires card controls directly to real backend settings and navigation callbacks", async () => {
    const onOpenSettingsSection = vi.fn();

    render(
      <StartupSetup
        runtime={{ init: null, initError: null }}
        onOpenSettingsSection={onOpenSettingsSection}
        onComplete={vi.fn()}
      />,
    );
    await waitFor(() => expect(screen.getByTestId("startup-setup-cards")).toBeTruthy());

    // Models & SDK card: Smart Auto switch + Configure Keys link
    fireEvent.click(screen.getByTestId("setup-auto-routing-switch"));
    await waitFor(() =>
      expect(mockAgentClient.agentsDefaultsSave).toHaveBeenCalledWith(
        expect.objectContaining({ autoModeEnabled: true }),
      ),
    );
    fireEvent.click(screen.getByTestId("setup-open-models"));
    expect(onOpenSettingsSection).toHaveBeenCalledWith("model");

    // Workspace card: Tab Complete switch
    fireEvent.click(screen.getByTestId("setup-tab-switch"));
    await waitFor(() =>
      expect(mockAgentClient.agentRuntimeConfigUpdate).toHaveBeenCalledWith({
        tabEnabled: false,
      }),
    );
  });

  it("opens website sign-in and sign-up and keeps Continue available", async () => {
    const onContinue = vi.fn();
    const { container } = render(
      <StartupWelcome onContinue={onContinue} />,
    );

    expect(container.querySelector(".settings-section, .settings-group")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Choose how to continue" })).toBeNull();
    expect(container.querySelector("form")).toBeNull();

    const header = screen.getByTestId("startup-brand-header");
    expect(header.textContent).toContain("Welcome to Ninsor");
    expect(header.textContent).toContain("A focused workspace for building with AI.");
    expect(container.querySelectorAll("main img")).toHaveLength(1);
    const centeredBody = screen.getByTestId("startup-welcome-actions-center");
    expect(centeredBody.classList.contains("wb-spring-in")).toBe(true);
    const centeredHeader = centeredBody.querySelector('[data-testid="startup-brand-header"]');
    const actionsGroup = centeredBody.querySelector(".startup-welcome__actions");
    expect(centeredHeader).not.toBeNull();
    expect(actionsGroup).not.toBeNull();
    expect(
      centeredHeader!.compareDocumentPosition(actionsGroup!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("shell:open-external", {
        url: "https://ninsor.com/login",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("shell:open-external", {
        url: "https://ninsor.com/signup",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("renders the unified brand header identically via StartupBrandHeader", () => {
    render(<StartupBrandHeader />);
    const header = screen.getByTestId("startup-brand-header");
    expect(screen.getByRole("heading", { name: "Welcome to Ninsor" })).toBeTruthy();
    expect(screen.getByText("A focused workspace for building with AI.")).toBeTruthy();
    expect(header.querySelector("img.startup-welcome__logo")).not.toBeNull();
  });

  it("renders minimal onboarding TitleBar with corner brand logo and keeps header Back/Forward aligned to Home menu slot", () => {
    const { container, rerender } = render(<TitleBar minimal onPlaceholder={vi.fn()} />);
    const minimalBar = screen.getByTestId("titlebar-minimal");
    const placeholderMenus = screen.getByTestId("titlebar-menus-placeholder");
    expect(minimalBar.classList.contains("titlebar--minimal")).toBe(true);
    expect(minimalBar.hasAttribute("data-app-drag")).toBe(true);
    expect(placeholderMenus.getAttribute("aria-hidden")).toBe("true");
    expect(placeholderMenus.textContent).toContain("FileEditWindowHelp");
    expect(container.querySelector("button.titlebar__brand img.titlebar__brand-logo")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Go Back" })).toBeNull();

    const onNavigateBack = vi.fn();
    const onNavigateForward = vi.fn();
    rerender(
      <TitleBar
        minimal
        onPlaceholder={vi.fn()}
        canNavigateBack
        canNavigateForward={false}
        onNavigateBack={onNavigateBack}
        onNavigateForward={onNavigateForward}
      />,
    );

    const backBtn = screen.getByRole("button", { name: "Go Back" }) as HTMLButtonElement;
    const forwardBtn = screen.getByRole("button", { name: "Go Forward" }) as HTMLButtonElement;
    expect(backBtn.disabled).toBe(false);
    expect(forwardBtn.disabled).toBe(true);
    expect(container.querySelector("button.titlebar__brand img.titlebar__brand-logo")).not.toBeNull();
    expect(
      placeholderMenus.compareDocumentPosition(backBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(backBtn);
    expect(onNavigateBack).toHaveBeenCalledOnce();
  });
});
