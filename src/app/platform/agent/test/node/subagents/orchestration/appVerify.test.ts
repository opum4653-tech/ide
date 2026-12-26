/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeRgbContrastRatio, resolveElectronLaunchTarget, runAutonomousAppVerification } from "../../../../node/subagents/orchestration/appVerify";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Autonomous app verification runner (Web + isolated Electron)", () => {
  it("enforces workspace root confinement on electronEntry and rejects path traversal", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-verify-scope-"));
    tempDirs.push(root);

    const res = await runAutonomousAppVerification({
      cwd: root,
      electronEntry: "../outside-entry.js",
    });
    expect(res.ok).toBe(false);
    expect(res.checks[0]?.detail).toMatch(/escapes workspace root/i);
  });

  it("isolates Electron launch env, tests Day/Dark theme contrast & IPC responsiveness, and cleans temp dir", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-verify-el-"));
    mkdirSync(join(root, "dist", "main"), { recursive: true });
    writeFileSync(join(root, "dist", "main", "index.js"), "// mock entry", "utf8");
    tempDirs.push(root);

    let capturedEnv: Record<string, string> = {};
    let closed = false;

    const result = await runAutonomousAppVerification(
      {
        cwd: root,
        electronEntry: "dist/main/index.js",
        checkThemes: true,
        agentDisabled: true,
        interactions: [{ click: "#send-btn", waitMs: 5 }],
      },
      undefined,
      {
        electronLauncher: async ({ env }) => {
          capturedEnv = env;
          return {
            async firstWindow() {
              return {
                on() {},
                async waitForLoadState() {},
                async waitForTimeout() {},
                async click() {},
                async fill() {},
                async evaluate<R, A = unknown>(_fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
                  if (arg === "light") {
                    return {
                      bg: "rgb(255, 255, 255)",
                      bodyColor: "rgb(31, 31, 31)",
                      linkColor: "rgb(37, 99, 235)",
                      mentionColor: "rgb(37, 99, 235)",
                    } as unknown as R;
                  }
                  if (arg === "dark") {
                    return {
                      bg: "rgb(23, 23, 23)",
                      bodyColor: "rgb(204, 204, 204)",
                      linkColor: "rgb(96, 165, 250)",
                      mentionColor: "rgb(96, 165, 250)",
                    } as unknown as R;
                  }
                  return "complete" as unknown as R;
                },
              };
            },
            async close() {
              closed = true;
            },
          };
        },
      },
    );

    expect(result.ok).toBe(true);
    expect(result.mode).toBe("electron");
    expect(closed).toBe(true);
    expect(capturedEnv.APP_AGENT_DISABLED).toBe("1");
    expect(capturedEnv.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(result.themeReports).toHaveLength(2);
    expect(result.themeReports.every((r) => r.passed)).toBe(true);
    expect(computeRgbContrastRatio("rgb(37, 99, 235)", "rgb(255, 255, 255)")).toBeGreaterThan(4.5);
    expect(result.isolatedTempDir).toBeTruthy();
    expect(existsSync(result.isolatedTempDir!)).toBe(false);
  });

  it("verifies localhost web previews via injected browser runner and flags runtime console errors", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-verify-web-"));
    tempDirs.push(root);

    const browserTaskRunner = vi.fn(async () => ({
      ok: true,
      goal: "Verify UI",
      url: "http://127.0.0.1:4173",
      title: "App",
      summary: "Loaded",
      steps: [],
      consoleErrors: [{ text: "Uncaught error" }],
      pageErrors: [],
      failedRequests: [],
    }));

    const res = await runAutonomousAppVerification(
      { cwd: root, previewUrl: "http://127.0.0.1:4173" },
      undefined,
      { browserTaskRunner },
    );
    expect(res.ok).toBe(false);
    expect(res.consoleErrors).toEqual(["Uncaught error"]);

    const blocked = await runAutonomousAppVerification(
      { cwd: root, previewUrl: "file:///C:/Windows/System32/cmd.exe" },
      undefined,
      { browserTaskRunner },
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.checks[0]?.detail).toMatch(/Blocked URL scheme|Invalid verification URL/i);
  });

  it("resolves workspace root when entry matches package.json main and rejects indistinguishable Day link colors", async () => {
    const root = mkdtempSync(join(tmpdir(), "app-verify-launch-"));
    mkdirSync(join(root, "dist", "main"), { recursive: true });
    const entry = join(root, "dist", "main", "index.js");
    writeFileSync(entry, "// main", "utf8");
    writeFileSync(join(root, "package.json"), JSON.stringify({ main: "./dist/main/index.js" }), "utf8");
    tempDirs.push(root);

    expect(resolveElectronLaunchTarget(root, entry)).toBe(root);
    expect(resolveElectronLaunchTarget(root, join(root, "other.js"))).toBe(join(root, "other.js"));

    const subtleFail = await runAutonomousAppVerification(
      { cwd: root, electronEntry: "dist/main/index.js", checkThemes: true },
      undefined,
      {
        electronLauncher: async () => ({
          async firstWindow() {
            return {
              on() {},
              async waitForLoadState() {},
              async waitForTimeout() {},
              async click() {},
              async fill() {},
              async evaluate<R, A = unknown>(_fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R> {
                if (arg === "light") {
                  return {
                    bg: "rgb(255, 255, 255)",
                    bodyColor: "rgb(31, 31, 31)",
                    linkColor: "rgb(31, 31, 31)",
                    mentionColor: "rgb(31, 31, 31)",
                  } as unknown as R;
                }
                if (arg === "dark") {
                  return {
                    bg: "rgb(23, 23, 23)",
                    bodyColor: "rgb(204, 204, 204)",
                    linkColor: "rgb(96, 165, 250)",
                    mentionColor: "rgb(96, 165, 250)",
                  } as unknown as R;
                }
                return "complete" as unknown as R;
              },
            };
          },
          async close() {},
        }),
      },
    );
    expect(subtleFail.ok).toBe(false);
    expect(subtleFail.themeReports[0]?.passed).toBe(false);
  });
});
