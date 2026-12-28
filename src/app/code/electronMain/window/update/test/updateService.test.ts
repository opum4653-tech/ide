/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  compareSemver,
  DisablementReason,
  StateType,
  toUpdateSnapshot,
} from "../../../../../platform/environment/common/update";
import {
  createMemoryUpdateConfigStore,
  createSqliteUpdateConfigStore,
  downloadUpdateAsset,
  InactiveUpdateService,
  PosixUpdateService,
  WinUpdateService,
} from "../index";

vi.mock("electron", () => ({
  app: {
    getVersion: () => "0.16.0",
    getPath: () => tmpdir(),
    isPackaged: true,
    quit: vi.fn(),
  },
  shell: {
    openExternal: vi.fn().mockResolvedValue(undefined),
    openPath: vi.fn().mockResolvedValue(""),
  },
  BrowserWindow: {
    getAllWindows: () => [],
  },
  ipcMain: {
    handle: vi.fn(),
    removeHandler: vi.fn(),
  },
}));

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  for (const dir of tempDirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup of test temp directories.
    }
  }
});

describe("VS Code Auto-Update Module", () => {
  it("enters Disabled(MissingConfiguration) gracefully when no update server URL is set", async () => {
    const configStore = createMemoryUpdateConfigStore({ mode: "default" });
    const service = new WinUpdateService({
      currentVersion: "0.16.0",
      manifestUrl: "",
      isPackaged: true,
      configStore,
      updatesDir: makeTempDir("upd-empty-"),
    });

    await service.initialize();
    expect(service.state).toEqual({
      type: StateType.Disabled,
      reason: DisablementReason.MissingConfiguration,
    });

    await service.checkForUpdates(true);
    const snap = toUpdateSnapshot({
      state: service.state,
      config: service.getConfiguration(),
      currentVersion: "0.16.0",
    });
    expect(snap.status).toBe("disabled");
    expect(snap.config.configured).toBe(false);
    expect(snap.config.disablementReason).toBe(DisablementReason.MissingConfiguration);
    service.dispose();
  });

  it("stops background timers and suppresses checks when Auto-Update is disabled from Settings", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ version: "0.17.0", url: "https://updates.example.com/setup.exe" }), {
        status: 200,
      }),
    );
    const configStore = createMemoryUpdateConfigStore({ mode: "default" });
    const service = new WinUpdateService({
      currentVersion: "0.16.0",
      manifestUrl: "https://updates.example.com/latest.json",
      isPackaged: true,
      initialDelayMs: 1_000,
      pollIntervalMs: 5_000,
      configStore,
      fetchImpl: fetchMock as unknown as typeof fetch,
      updatesDir: makeTempDir("upd-toggle-"),
    });

    await service.initialize();
    expect(service.state.type).toBe(StateType.Idle);

    // Disable from settings before the startup check fires.
    const disabledConfig = await service.setUpdateMode("none");
    expect(disabledConfig.mode).toBe("none");
    expect(disabledConfig.disablementReason).toBe(DisablementReason.ManuallyDisabled);
    expect(service.state).toEqual({
      type: StateType.Disabled,
      reason: DisablementReason.ManuallyDisabled,
    });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock).not.toHaveBeenCalled();

    // Even explicit checks stay disabled while mode === "none".
    await service.checkForUpdates(true);
    expect(fetchMock).not.toHaveBeenCalled();

    // Re-enabling switches back to Idle and allows checks.
    const enabledConfig = await service.setUpdateMode("manual");
    expect(enabledConfig.mode).toBe("manual");
    expect(enabledConfig.disablementReason).toBeUndefined();
    expect(service.state.type).toBe(StateType.Idle);

    await service.checkForUpdates(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(service.state.type).toBe(StateType.AvailableForDownload);
    service.dispose();
  });

  it("downloads Windows Inno installer, verifies SHA-256, and launches silent install on quitAndInstall", async () => {
    const installerPayload = Buffer.from("mock-inno-installer-binary-v0.17.0");
    const expectedSha = createHash("sha256").update(installerPayload).digest("hex");
    const launched: Array<{ filePath: string; args: readonly string[] }> = [];
    const quitMock = vi.fn();

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const target = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (target.endsWith("/latest.json")) {
        return new Response(
          JSON.stringify({
            version: "0.17.0",
            productVersion: "0.17.0",
            url: "https://updates.example.com/NinsorSetup-0.17.0.exe",
            sha256hash: expectedSha,
            notes: ["Faster cold start", "Settings update toggle"],
          }),
          { status: 200 },
        );
      }
      return new Response(installerPayload, {
        status: 200,
        headers: { "content-length": String(installerPayload.byteLength) },
      });
    });

    const updatesDir = makeTempDir("upd-win-");
    const states: StateType[] = [];
    const progressPercents: number[] = [];

    const service = new WinUpdateService({
      currentVersion: "0.16.0",
      manifestUrl: "https://updates.example.com/latest.json",
      isPackaged: true,
      configStore: createMemoryUpdateConfigStore({ mode: "manual" }),
      fetchImpl: fetchMock as unknown as typeof fetch,
      updatesDir,
      launchInstallerImpl: (filePath, args) => launched.push({ filePath, args }),
      quitAppImpl: quitMock,
    });

    service.onDidChangeState((st) => states.push(st.type));
    service.onDidDownloadProgress((p) => progressPercents.push(p.percent));

    await service.initialize();
    await service.checkForUpdates(true);
    expect(service.state.type).toBe(StateType.AvailableForDownload);

    await service.downloadUpdate(true);
    expect(service.state.type).toBe(StateType.Downloaded);
    expect(progressPercents.at(-1)).toBe(100);

    await service.quitAndInstall();
    expect(states).toContain(StateType.Updating);
    expect(states).toContain(StateType.Ready);
    expect(launched).toHaveLength(1);
    expect(launched[0].filePath).toBe(join(updatesDir, "NinsorSetup-0.17.0.exe"));
    expect(launched[0].args).toEqual(["/SILENT", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS"]);
    expect(existsSync(launched[0].filePath)).toBe(true);
    expect(readFileSync(launched[0].filePath)).toEqual(installerPayload);
    expect(quitMock).toHaveBeenCalledTimes(1);
    service.dispose();
  });

  it("rejects corrupted downloads when SHA-256 hash mismatches and cleans temp files", async () => {
    const dir = makeTempDir("upd-sha-fail-");
    const fetchMock = vi.fn(async () => new Response("corrupted-bytes", { status: 200 }));

    await expect(
      downloadUpdateAsset({
        url: "https://updates.example.com/NinsorSetup-0.17.0.exe",
        targetDir: dir,
        expectedSha256: "0000000000000000000000000000000000000000000000000000000000000000",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toThrow(/SHA-256 verification failed/i);

    expect(existsSync(join(dir, "NinsorSetup-0.17.0.exe"))).toBe(false);
  });

  it("persists update.mode and enableAutoDownload in SQLite across store instances", async () => {
    const dbDir = makeTempDir("upd-sqlite-");
    const storeA = createSqliteUpdateConfigStore(() => dbDir);
    expect(storeA.read()).toEqual({ mode: "default", enableAutoDownload: false });

    storeA.write({ mode: "none", enableAutoDownload: true });

    const storeB = createSqliteUpdateConfigStore(() => dbDir);
    expect(storeB.read()).toEqual({ mode: "none", enableAutoDownload: true });
  });

  it("supports POSIX updates, InactiveUpdateService, and semver comparisons", async () => {
    expect(compareSemver("0.17.0", "0.16.0")).toBeGreaterThan(0);
    expect(compareSemver("v0.16.0", "0.16.0")).toBe(0);
    expect(compareSemver("0.15.9", "0.16.0")).toBeLessThan(0);

    const inactive = new InactiveUpdateService({
      configStore: createMemoryUpdateConfigStore({ mode: "default" }),
    });
    await inactive.initialize();
    expect(inactive.state).toEqual({
      type: StateType.Disabled,
      reason: DisablementReason.DisabledByEnvironment,
    });

    const posix = new PosixUpdateService({
      platform: "darwin",
      currentVersion: "0.16.0",
      manifestUrl: "",
      configStore: createMemoryUpdateConfigStore({ mode: "default" }),
      updatesDir: makeTempDir("upd-posix-"),
    });
    await posix.initialize();
    expect(posix.state).toEqual({
      type: StateType.Disabled,
      reason: DisablementReason.MissingConfiguration,
    });
    posix.dispose();
  });
});
