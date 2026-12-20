/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { validateNavigationUrl } from "../../../../browser/security";
import { isWithinRoot, resolveToolPath } from "../../tools/fs/paths";
import { runBrowserSubagentTask, type BrowserSubagentResult } from "../browser/runner";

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

export interface AppVerificationDeps {
  browserTaskRunner?: typeof runBrowserSubagentTask;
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

function parseRgbTuple(rgb: string): [number, number, number] | null {
  const m = rgb.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const norm = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * norm[0]! + 0.7152 * norm[1]! + 0.0722 * norm[2]!;
}

export function computeRgbContrastRatio(fg: string, bg: string): number | null {
  const f = parseRgbTuple(fg);
  const b = parseRgbTuple(bg);
  if (!f || !b) return null;
  const l1 = relativeLuminance(f);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

function buildIsolatedElectronEnv(tempRoot: string, cwd: string, agentDisabled: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k === "ELECTRON_RUN_AS_NODE") continue;
    if (typeof v === "string") out[k] = v;
  }
  out.PI_APP_DATA_DIR = join(tempRoot, "appData");
  out.APP_DEV_USER_DATA = join(tempRoot, "userData");
  out.APP_LOGS_DIR = join(tempRoot, "logs");
  out.PI_HOME = join(tempRoot, "piHome");
  out.APP_CWD = cwd;
  if (agentDisabled) {
    out.APP_AGENT_DISABLED = "1";
  } else {
    delete out.APP_AGENT_DISABLED;
  }
  return out;
}

export function resolveElectronLaunchTarget(cwd: string, entryPath: string): string {
  try {
    const pkgPath = join(cwd, "package.json");
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { main?: string };
      if (typeof pkg.main === "string" && pkg.main.trim().length > 0) {
        const declaredMain = resolve(cwd, pkg.main);
        if (resolve(entryPath) === declaredMain) {
          return cwd;
        }
      }
    }
  } catch {
    // Ignore package.json parse errors and use resolved entryPath directly
  }
  return entryPath;
}

async function defaultElectronLauncher(opts: {
  entryPath: string;
  cwd: string;
  env: Record<string, string>;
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

async function runWebCheck(
  previewUrl: string,
  goal: string | undefined,
  signal: AbortSignal | undefined,
  runner: typeof runBrowserSubagentTask,
): Promise<{ check: AppVerificationCheck; result?: BrowserSubagentResult }> {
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
    undefined,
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

/**
 * Autonomous app-verification runner for live Web previews (via `browserAgent`) and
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
    const runner = deps.browserTaskRunner ?? runBrowserSubagentTask;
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
    summary: checks.map((c) => `[${c.passed ? "PASS" : "FAIL"}] ${c.name}: ${c.detail}`).join("\n"),
  };
}
