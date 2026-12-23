/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { validateNavigationUrl } from "../../../../../../src/app/code/electronMain/browser/settings";
import { isWithinRoot, resolveToolPath } from "../../../../tools/src/fs/workspace/paths";

export interface ElectronUiAction {
  click?: string;
  fillSelector?: string;
  fillValue?: string;
  waitMs?: number;
}

export interface AppVerificationRequest {
  cwd: string;
  previewUrl?: string;
  electronEntry?: string;
  goal?: string;
  checkThemes?: boolean;
  agentDisabled?: boolean;
  maxIpcLagMs?: number;
  interactions?: readonly ElectronUiAction[];
}

export interface ThemeContrastReport {
  theme: "light" | "dark";
  backgroundRgb: string;
  linkRgb: string;
  mentionRgb?: string;
  passed: boolean;
  detail: string;
}

export interface AppVerificationCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface AppVerificationResult {
  ok: boolean;
  mode: "web" | "electron" | "combined";
  checks: AppVerificationCheck[];
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  ipcLatencyMs?: number;
  themeReports: ThemeContrastReport[];
  isolatedTempDir?: string;
  summary: string;
}

export interface WebVerifyResult {
  ok: boolean;
  summary: string;
  consoleErrors: Array<{ text: string }>;
  pageErrors: Array<{ message: string }>;
  failedRequests: Array<{ method: string; url: string; status?: number; failedReason?: string }>;
}

export type WebVerifyRunner = (
  request: { url: string; goal: string; runAudit: boolean; captureFinalScreenshot: boolean },
  signal?: AbortSignal,
) => Promise<WebVerifyResult>;

export interface AppVerificationDeps {
  browserTaskRunner?: WebVerifyRunner;
  electronLauncher?: (opts: {
    entryPath: string;
    cwd: string;
    env: Record<string, string>;
    signal?: AbortSignal;
  }) => Promise<ElectronVerifyHandle>;
}

export interface ElectronVerifyPageHandle {
  on(event: "console", listener: (msg: { type(): string; text(): string }) => void): void;
  on(event: "pageerror", listener: (err: Error) => void): void;
  waitForLoadState?(state?: "load" | "domcontentloaded" | "networkidle", opts?: { timeout?: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  click(selector: string, opts?: { timeout?: number }): Promise<void>;
  fill(selector: string, value: string, opts?: { timeout?: number }): Promise<void>;
  evaluate<R, A = unknown>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>;
}

export interface ElectronVerifyHandle {
  firstWindow(): Promise<ElectronVerifyPageHandle>;
  close(): Promise<void>;
}

function resolveElectronLaunchTarget(cwd: string, entryPath: string): string {
  const root = resolve(cwd);
  const entry = resolve(entryPath);
  const packagePath = join(root, "package.json");
  if (existsSync(packagePath)) {
    try {
      const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as { main?: unknown };
      if (typeof pkg.main === "string") {
        const pkgMain = resolve(root, pkg.main);
        if (pkgMain === entry || resolve(pkgMain, "..") === entry || resolve(pkgMain, "index.js") === entry) {
          return root;
        }
      }
    } catch {
      // Ignore invalid package.json and launch the explicit entry.
    }
  }
  return entry;
}

function buildIsolatedElectronEnv(tempDir: string, cwd: string, agentDisabled: boolean): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) env[key] = value;
  }
  env.APP_AGENT_DIR = tempDir;
  env.PI_APP_DATA_DIR = tempDir;
  env.APP_LOGS_DIR = join(tempDir, "logs");
  env.NINIDE_VERIFY_CWD = cwd;
  delete env.ELECTRON_RUN_AS_NODE;
  if (agentDisabled) env.APP_AGENT_DISABLED = "1";
  return env;
}

async function defaultElectronLauncher(opts: {
  entryPath: string;
  cwd: string;
  env: Record<string, string>;
  signal?: AbortSignal;
}): Promise<ElectronVerifyHandle> {
  const pwPkg = "playwright";
  const pw = (await import(/* @vite-ignore */ pwPkg)) as typeof import("playwright");
  let electronBinary: string | undefined;
  try {
    const req = createRequire(join(opts.cwd, "package.json"));
    const resolved = req("electron") as unknown;
    if (typeof resolved === "string") electronBinary = resolved;
  } catch {
    try {
      const req = createRequire(import.meta.url);
      const resolved = req("electron") as unknown;
      if (typeof resolved === "string") electronBinary = resolved;
    } catch {
      electronBinary = process.versions.electron ? process.execPath : undefined;
    }
  }
  const launchTarget = resolveElectronLaunchTarget(opts.cwd, opts.entryPath);
  const app = await pw._electron.launch({
    ...(electronBinary ? { executablePath: electronBinary } : {}),
    args: [launchTarget],
    cwd: opts.cwd,
    env: opts.env,
    timeout: 45_000,
  });
  return app as unknown as ElectronVerifyHandle;
}

async function defaultWebVerifyRunner(
  request: { url: string },
  signal?: AbortSignal,
): Promise<WebVerifyResult> {
  const pwPkg = "playwright";
  const pw = (await import(/* @vite-ignore */ pwPkg)) as typeof import("playwright");
  const browser = await pw.chromium.launch({ headless: true });
  const consoleErrors: Array<{ text: string }> = [];
  const pageErrors: Array<{ message: string }> = [];
  const failedRequests: Array<{ method: string; url: string; status?: number; failedReason?: string }> = [];
  try {
    const page = await browser.newPage();
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push({ text: msg.text() });
    });
    page.on("pageerror", (err) => pageErrors.push({ message: err.message }));
    page.on("requestfailed", (req) => {
      failedRequests.push({ method: req.method(), url: req.url(), failedReason: req.failure()?.errorText });
    });
    page.on("response", (res) => {
      if (res.status() >= 400) failedRequests.push({ method: res.request().method(), url: res.url(), status: res.status() });
    });
    const abort = () => void page.close().catch(() => undefined);
    signal?.addEventListener("abort", abort, { once: true });
    try {
      await page.goto(request.url, { waitUntil: "load", timeout: 30_000 });
    } finally {
      signal?.removeEventListener("abort", abort);
    }
    return {
      ok: true,
      summary: `Loaded ${request.url} in official Chromium`,
      consoleErrors,
      pageErrors,
      failedRequests,
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
}

async function runWebCheck(
  previewUrl: string,
  goal: string | undefined,
  signal: AbortSignal | undefined,
  runner: WebVerifyRunner,
): Promise<{ check: AppVerificationCheck; result?: WebVerifyResult }> {
  const urlCheck = validateNavigationUrl(previewUrl);
  if (!urlCheck.ok) {
    return {
      check: {
        name: `web:${previewUrl}`,
        passed: false,
        detail: `Invalid verification URL: ${urlCheck.error}`,
      },
    };
  }
  const result = await runner(
    {
      url: urlCheck.url,
      goal:
        goal?.trim() ||
        `Inspect ${urlCheck.url} interactively and verify zero consoleErrors, zero pageErrors, and zero failedRequests.`,
      runAudit: true,
      captureFinalScreenshot: true,
    },
    signal,
  );
  const issueCount = result.consoleErrors.length + result.pageErrors.length + result.failedRequests.length;
  const passed = result.ok && issueCount === 0;
  return {
    check: {
      name: `web:${urlCheck.url}`,
      passed,
      detail: `consoleErrors=${result.consoleErrors.length}, pageErrors=${result.pageErrors.length}, failedRequests=${result.failedRequests.length}; ${result.summary}`.slice(0, 800),
    },
    result,
  };
}

async function probeThemeContrast(
  page: ElectronVerifyPageHandle,
  theme: "light" | "dark",
): Promise<ThemeContrastReport> {
  const probed = await page.evaluate(
    async (targetTheme: "light" | "dark") => {
      const prevTheme = document.documentElement.getAttribute("data-theme");
      document.documentElement.setAttribute("data-theme", targetTheme);
      const probe = document.createElement("div");
      probe.className = "markdown-body";
      probe.style.position = "fixed";
      probe.style.left = "-9999px";
      const anchor = document.createElement("a");
      anchor.href = "#verify";
      anchor.textContent = "verify-link";
      const mention = document.createElement("span");
      mention.className = "md-clickable-path";
      const code = document.createElement("code");
      code.textContent = "src/main.ts";
      mention.appendChild(code);
      probe.append(anchor, mention);
      document.body.appendChild(probe);
      const rootStyle = getComputedStyle(document.documentElement);
      const bodyStyle = getComputedStyle(document.body);
      const rawBg = bodyStyle.backgroundColor;
      const bg =
        rawBg && rawBg !== "rgba(0, 0, 0, 0)" && rawBg !== "transparent"
          ? rawBg
          : rootStyle.backgroundColor || (targetTheme === "dark" ? "rgb(24, 24, 24)" : "rgb(255, 255, 255)");
      const bodyColor = bodyStyle.color || getBodyFallbackMatch(bg, targetTheme);
      const linkColor = getComputedStyle(anchor).color || "";
      const mentionColor = getComputedStyle(code).color || "";
      probe.remove();
      if (prevTheme === null) {
        document.documentElement.removeAttribute("data-theme");
      } else {
        document.documentElement.setAttribute("data-theme", prevTheme);
      }
      return { bg, bodyColor, linkColor, mentionColor };
    },
    theme,
  );

  const linkRatio = computeRgbContrastRatio(probed.linkColor, probed.bg);
  const mentionRatio = computeRgbContrastRatio(probed.mentionColor, probed.bg);
  const linkDistinct = probed.linkColor !== probed.bodyColor && probed.linkColor !== getBodyFallbackMatch(probed.bg, theme);
  const passed = Boolean(
    probed.linkColor &&
      linkDistinct &&
      (linkRatio === null || linkRatio >= 3) &&
      (mentionRatio === null || mentionRatio >= 3),
  );
  return {
    theme,
    backgroundRgb: probed.bg,
    linkRgb: probed.linkColor,
    ...(probed.mentionColor ? { mentionRgb: probed.mentionColor } : {}),
    passed,
    detail: `bg=${probed.bg}, link=${probed.linkColor} (ratio=${linkRatio ?? "n/a"}), mention=${probed.mentionColor} (ratio=${mentionRatio ?? "n/a"})`,
  };
}

function getBodyFallbackMatch(bg: string, theme: "light" | "dark"): string {
  void bg;
  return theme === "dark" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)";
}

export function computeRgbContrastRatio(foreground: string, background: string): number | null {
  const parse = (value: string): [number, number, number] | null => {
    const match = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(value);
    if (!match) return null;
    return [Number(match[1]), Number(match[2]), Number(match[3])];
  };
  const fg = parse(foreground);
  const bg = parse(background);
  if (!fg || !bg) return null;
  const luminance = ([r, g, b]: [number, number, number]): number => {
    const channel = (v: number) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Autonomous app-verification runner for live Web previews (official Playwright Chromium) and
 * isolated Playwright `_electron` UI / Day-Dark theme / responsiveness verification.
 */
export async function runAutonomousAppVerification(
  request: AppVerificationRequest,
  signal?: AbortSignal,
  deps: AppVerificationDeps = {},
): Promise<AppVerificationResult> {
  const checks: AppVerificationCheck[] = [];
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];
  const themeReports: ThemeContrastReport[] = [];
  let ipcLatencyMs: number | undefined;
  let isolatedTempDir: string | undefined;

  if (request.previewUrl) {
    const runner = deps.browserTaskRunner ?? defaultWebVerifyRunner;
    try {
      const { check, result } = await runWebCheck(request.previewUrl, request.goal, signal, runner);
      checks.push(check);
      if (result) {
        for (const e of result.consoleErrors) consoleErrors.push(e.text);
        for (const e of result.pageErrors) pageErrors.push(e.message);
        for (const r of result.failedRequests) failedRequests.push(`${r.method} ${r.url} (${r.failedReason ?? r.status ?? "failed"})`);
      }
    } catch (err) {
      checks.push({
        name: `web:${request.previewUrl}`,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (request.electronEntry) {
    let resolvedEntry: string | null = null;
    try {
      resolvedEntry = resolveToolPath(request.cwd, request.electronEntry);
    } catch (err) {
      checks.push({
        name: `electron:${request.electronEntry}`,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    if (!resolvedEntry) {
      // Path confinement check failed cleanly
    } else if (!isWithinRoot(request.cwd, resolvedEntry)) {
      checks.push({
        name: `electron:${request.electronEntry}`,
        passed: false,
        detail: `Electron entry escapes workspace root: ${resolvedEntry}`,
      });
    } else if (!existsSync(resolvedEntry) && !deps.electronLauncher) {
      checks.push({
        name: `electron:${request.electronEntry}`,
        passed: false,
        detail: `Electron entry does not exist on disk: ${resolvedEntry}`,
      });
    } else {
      isolatedTempDir = mkdtempSync(join(tmpdir(), "app-verify-"));
      const env = buildIsolatedElectronEnv(isolatedTempDir, request.cwd, Boolean(request.agentDisabled));
      const launcher = deps.electronLauncher ?? defaultElectronLauncher;
      let handle: ElectronVerifyHandle | undefined;
      try {
        handle = await launcher({ entryPath: resolvedEntry, cwd: request.cwd, env, signal });
        const page = await handle.firstWindow();
        page.on("console", (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        });
        page.on("pageerror", (err) => {
          pageErrors.push(err.message);
        });
        await page.waitForLoadState?.("domcontentloaded", { timeout: 20_000 });
        await page.waitForLoadState?.("load", { timeout: 15_000 }).catch(() => undefined);
        await page.waitForTimeout(450);

        for (const step of request.interactions ?? []) {
          if (step.click) await page.click(step.click, { timeout: 10_000 });
          if (step.fillSelector && step.fillValue !== undefined) {
            await page.fill(step.fillSelector, step.fillValue, { timeout: 10_000 });
          }
          if (step.waitMs && step.waitMs > 0) await page.waitForTimeout(Math.min(step.waitMs, 5_000));
        }

        const t0 = Date.now();
        await page.evaluate(() => document.readyState);
        ipcLatencyMs = Math.max(0, Date.now() - t0);
        const maxLag = request.maxIpcLagMs ?? 500;
        const lagOk = ipcLatencyMs <= maxLag;

        if (request.checkThemes) {
          themeReports.push(await probeThemeContrast(page, "light"));
          themeReports.push(await probeThemeContrast(page, "dark"));
        }

        const themesPassed = themeReports.every((r) => r.passed);
        const zeroRuntimeErrors = consoleErrors.length === 0 && pageErrors.length === 0;
        checks.push({
          name: `electron:${request.electronEntry}`,
          passed: lagOk && themesPassed && zeroRuntimeErrors,
          detail: `ipcLatencyMs=${ipcLatencyMs} (limit=${maxLag}), consoleErrors=${consoleErrors.length}, pageErrors=${pageErrors.length}, themes=${themeReports.length > 0 ? themeReports.every((r) => r.passed) : "skipped"}`,
        });
      } catch (err) {
        checks.push({
          name: `electron:${request.electronEntry}`,
          passed: false,
          detail: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (handle) {
          await handle.close().catch(() => undefined);
        }
        try {
          rmSync(isolatedTempDir, { recursive: true, force: true });
        } catch {
          // Best-effort cleanup of temp dir
        }
      }
    }
  }

  const ok = checks.length > 0 && checks.every((c) => c.passed);
  const mode = request.previewUrl && request.electronEntry ? "combined" : request.electronEntry ? "electron" : "web";
  return {
    ok,
    mode,
    checks,
    consoleErrors,
    pageErrors,
    failedRequests,
    ...(ipcLatencyMs !== undefined ? { ipcLatencyMs } : {}),
    themeReports,
    ...(isolatedTempDir ? { isolatedTempDir } : {}),
    summary: ok
      ? `All ${checks.length} verification check(s) passed.`
      : `${checks.filter((c) => !c.passed).length} of ${checks.length} verification check(s) failed.`,
  };
}

export { resolveElectronLaunchTarget };
