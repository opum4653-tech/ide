/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Page } from "playwright";
import { validateNavigationUrl } from "../settings";
import { snapshotInPage } from "./pageScripts";
import type { BrowserSession } from "./session";

type ParamMap = Record<string, unknown>;

function str(params: ParamMap, key: string): string | undefined {
  return typeof params[key] === "string" ? String(params[key]) : undefined;
}

function num(params: ParamMap, key: string): number | undefined {
  return typeof params[key] === "number" && Number.isFinite(params[key]) ? Number(params[key]) : undefined;
}

function bool(params: ParamMap, key: string): boolean | undefined {
  return typeof params[key] === "boolean" ? Boolean(params[key]) : undefined;
}

function selectorFromParams(params: ParamMap): string {
  const selector = str(params, "selector");
  if (selector && selector.trim()) return selector.trim();
  const ref = params.ref;
  if (ref !== undefined && ref !== null && String(ref) !== "") {
    return `[data-ninide-ref="${String(ref).replace(/"/g, '\\"')}"]`;
  }
  throw new Error("Pass 'ref' from browser_snapshot or a CSS 'selector'.");
}

async function pageTitle(page: Page): Promise<string> {
  return page.title().catch(() => "");
}

/**
 * Maps the existing external-browser command names to Playwright page actions.
 */
export async function runBrowserAction(
  session: BrowserSession,
  action: string,
  params: ParamMap = {},
): Promise<Record<string, unknown>> {
  const tabId = num(params, "tabId");

  switch (action) {
    case "tabs_list":
      return { tabs: await session.listTabs() };

    case "activate_tab": {
      const tab = await session.activateTab(tabId);
      return { ok: true, tab };
    }

    case "close_tab": {
      const closedTabId = await session.closeTab(tabId);
      return { ok: true, closedTabId };
    }

    case "navigate": {
      const valid = validateNavigationUrl(str(params, "url") ?? "");
      if (!valid.ok) throw new Error(valid.error);
      if (valid.url === "about:blank") throw new Error("Enter a web address to navigate to.");
      const { id, page } = await session.resolveTab(tabId);
      await page.goto(valid.url, { waitUntil: "domcontentloaded", timeout: 25_000 });
      return { ok: true, tab: await session.tabInfo(id) };
    }

    case "back": {
      const { id, page } = await session.resolveTab(tabId);
      await page.goBack({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
      return { ok: true, tab: await session.tabInfo(id) };
    }

    case "forward": {
      const { id, page } = await session.resolveTab(tabId);
      await page.goForward({ waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
      return { ok: true, tab: await session.tabInfo(id) };
    }

    case "reload": {
      const { id, page } = await session.resolveTab(tabId);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 20_000 });
      return { ok: true, tab: await session.tabInfo(id) };
    }

    case "snapshot": {
      const { id, page } = await session.resolveTab(tabId);
      await page.waitForLoadState("domcontentloaded", { timeout: 8_000 }).catch(() => undefined);
      const snap = await page.evaluate(snapshotInPage);
      return { ok: true, tabId: id, ...(snap as Record<string, unknown>) };
    }

    case "get_text": {
      const { page } = await session.resolveTab(tabId);
      const selector = str(params, "selector")?.trim() || "body";
      const text = await page.locator(selector).first().innerText({ timeout: 8_000 });
      return { ok: true, text: text.slice(0, 8000) };
    }

    case "click": {
      const { id, page } = await session.resolveTab(tabId);
      const selector = selectorFromParams(params);
      await page.locator(selector).first().click({ timeout: 8_000 });
      await page.waitForTimeout(350);
      return { ok: true, tab: await session.tabInfo(id) };
    }

    case "fill": {
      const { page } = await session.resolveTab(tabId);
      const selector = selectorFromParams(params);
      const value = str(params, "value") ?? "";
      await page.locator(selector).first().fill(value, { timeout: 8_000 });
      if (bool(params, "submit") === true) {
        await page.evaluate((sel) => {
          const el = document.querySelector(sel) as HTMLInputElement | null;
          const form = (el && (el.form || el.closest("form"))) as HTMLFormElement | null;
          if (form && form.requestSubmit) form.requestSubmit();
        }, selector);
      }
      return { ok: true, value: value.slice(0, 80) };
    }

    case "select": {
      const { page } = await session.resolveTab(tabId);
      const selector = selectorFromParams(params);
      const value = str(params, "value") ?? "";
      const locator = page.locator(selector).first();
      try {
        await locator.selectOption({ value }, { timeout: 8_000 });
      } catch {
        await locator.selectOption({ label: value }, { timeout: 8_000 });
      }
      return { ok: true, value };
    }

    case "hover": {
      const { page } = await session.resolveTab(tabId);
      const selector = selectorFromParams(params);
      await page.locator(selector).first().hover({ timeout: 8_000 });
      return { ok: true };
    }

    case "press_key": {
      const { page } = await session.resolveTab(tabId);
      await page.keyboard.press(str(params, "key") ?? "Enter");
      return { ok: true };
    }

    case "scroll": {
      const { page } = await session.resolveTab(tabId);
      const direction = str(params, "direction") ?? "down";
      const amount = num(params, "amount") ?? 0;
      const scrollY = await page.evaluate(
        ({ dir, amt }) => {
          const step = typeof amt === "number" && amt > 0 ? amt : Math.round(window.innerHeight * 0.8);
          const dy =
            dir === "up"
              ? -step
              : dir === "top"
                ? -window.scrollY
                : dir === "bottom"
                  ? document.body.scrollHeight
                  : step;
          window.scrollBy(0, dy);
          return window.scrollY;
        },
        { dir: direction, amt: amount },
      );
      return { ok: true, scrollY };
    }

    case "wait_for": {
      const { page } = await session.resolveTab(tabId);
      const text = str(params, "text") ?? "";
      const selector = str(params, "selector")?.trim() ?? "";
      if (!text && !selector) throw new Error("waitFor needs 'text' or 'selector'.");
      const timeoutMs = Math.min(Math.max(num(params, "timeoutMs") ?? 10_000, 500), 60_000);
      const started = Date.now();
      try {
        await page.waitForFunction(
          ({ wantedText, wantedSelector }) => {
            if (wantedSelector) return Boolean(document.querySelector(wantedSelector));
            const body = document.body ? document.body.innerText : "";
            return body.includes(wantedText);
          },
          { wantedText: text, wantedSelector: selector },
          { timeout: timeoutMs },
        );
      } catch {
        throw new Error(
          "Timed out after " +
            timeoutMs +
            "ms waiting for " +
            (selector ? "selector " + selector : "text " + JSON.stringify(text)),
        );
      }
      return { ok: true, found: true, waitedMs: Date.now() - started };
    }

    case "evaluate": {
      const { page } = await session.resolveTab(tabId);
      const expression = str(params, "expression") ?? "undefined";
      const value = await page.evaluate(expression);
      return { ok: true, value: value === undefined ? null : value };
    }

    case "screenshot": {
      const { id, page } = await session.resolveTab(tabId);
      await page.bringToFront().catch(() => undefined);
      const buffer = await page.screenshot({ type: "png" });
      return {
        ok: true,
        tabId: id,
        base64Png: buffer.toString("base64"),
        url: page.url() || "",
        title: await pageTitle(page),
      };
    }

    default:
      throw new Error(`Unsupported browser action: ${action}`);
  }
}
