/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DisablementReason, State, StateType, type IUpdateSnapshot } from "@app/update";
import { AboutSettingsPage } from "../AboutSettingsPage";

const invokeMock = vi.fn();

vi.mock("@app/platform/electronApi", () => ({
  getElectronBridgeStatus: () => ({ available: true, apiVersion: 1 }),
  invoke: (channel: string, args?: unknown) => invokeMock(channel, args),
  listenSafe: vi.fn().mockResolvedValue(() => {}),
  electron: {},
}));

vi.mock("@app/locale/client", () => ({
  useLocale: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("@app/shared/useAgentPaths", () => ({
  useAgentPaths: () => ({
    auth: "/tmp/auth.json",
    home: "/tmp/home",
  }),
}));

function makeSnapshot(overrides: Partial<IUpdateSnapshot> = {}): IUpdateSnapshot {
  return {
    status: "disabled",
    state: State.Disabled(DisablementReason.MissingConfiguration),
    config: {
      mode: "default",
      enableAutoDownload: false,
      configured: false,
      disablementReason: DisablementReason.MissingConfiguration,
    },
    currentVersion: "0.16.0",
    ...overrides,
  };
}

describe("AboutSettingsPage VS Code Update Controls", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation(async (channel: string, args?: unknown) => {
      if (channel === "app:auto-update-state") {
        return makeSnapshot();
      }
      if (channel === "app:update-config-set") {
        const mode = (args as { mode?: string })?.mode ?? "none";
        const disabled = mode === "none";
        return {
          ok: true,
          config: {
            mode,
            enableAutoDownload: false,
            configured: false,
            disablementReason: disabled
              ? DisablementReason.ManuallyDisabled
              : DisablementReason.MissingConfiguration,
          },
          snapshot: makeSnapshot({
            state: State.Disabled(
              disabled ? DisablementReason.ManuallyDisabled : DisablementReason.MissingConfiguration,
            ),
            config: {
              mode: mode as "default" | "start" | "manual" | "none",
              enableAutoDownload: false,
              configured: false,
              disablementReason: disabled
                ? DisablementReason.ManuallyDisabled
                : DisablementReason.MissingConfiguration,
            },
          }),
        };
      }
      if (channel === "app:check-updates") {
        return makeSnapshot();
      }
      return null;
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders VS Code update controls and persists disabling Auto Update via IPC", async () => {
    render(<AboutSettingsPage />);

    const toggle = await screen.findByTestId("about-auto-update-toggle");
    expect((toggle as HTMLElement).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("about-update-status-desc").textContent).toBe("settings.update.missingConfig");

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("app:update-config-set", { mode: "none" });
    });

    await waitFor(() => {
      expect((screen.getByTestId("about-auto-update-toggle") as HTMLElement).getAttribute("aria-checked")).toBe(
        "false",
      );
      expect(screen.getByTestId("about-update-status-desc").textContent).toBe("settings.update.disabled");
      expect((screen.getByTestId("about-check-updates-btn") as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it("triggers manual update check when Auto Update is enabled", async () => {
    render(<AboutSettingsPage />);
    const btn = await screen.findByTestId("about-check-updates-btn");
    expect((btn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(btn);
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("app:check-updates", undefined);
    });
    expect(StateType.Disabled).toBe("disabled");
  });
});
