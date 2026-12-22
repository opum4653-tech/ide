import { requireHttpUrl, requireSelector } from "../shared/config.js";
import {
  clickInPage,
  evaluateInPage,
  fillInPage,
  getTextInPage,
  hoverInPage,
  pressKeyInPage,
  scrollInPage,
  selectInPage,
  snapshotInPage,
  waitCheckInPage,
} from "./page.js";

function tabInfo(tab) {
  return {
    tabId: tab.id,
    windowId: tab.windowId,
    url: tab.url || "",
    title: tab.title || "",
    active: Boolean(tab.active),
    status: tab.status || "",
  };
}

async function resolveTab(tabId) {
  if (typeof tabId === "number") return chrome.tabs.get(tabId);
  const focused = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (focused[0]) return focused[0];
  const current = await chrome.tabs.query({ active: true, currentWindow: true });
  if (current[0]) return current[0];
  throw new Error("No active tab found. Open a web page first (use browser_open).");
}

async function runInTab(tabId, func, args = [], world) {
  const injection = { target: { tabId }, func, args };
  if (world) injection.world = world;
  const results = await chrome.scripting.executeScript(injection);
  return results && results[0] ? results[0].result : undefined;
}

async function waitForTabComplete(tabId, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let tab = await chrome.tabs.get(tabId);
  while (Date.now() < deadline) {
    tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete" || !/^https?:/i.test(tab.url || "")) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  await new Promise((r) => setTimeout(r, 300));
  return chrome.tabs.get(tabId);
}

export async function runCommand(command, params = {}) {
  switch (command) {
    case "ping":
      return { pong: true, version: chrome.runtime.getManifest().version };

    case "tabs.list": {
      const tabs = await chrome.tabs.query({});
      return { tabs: tabs.map(tabInfo) };
    }

    case "tabs.open": {
      const url = requireHttpUrl(params.url);
      const tab = await chrome.tabs.create({ url, active: params.active !== false });
      return { ok: true, tab: tabInfo(tab) };
    }

    case "tabs.activate": {
      const tab = await resolveTab(params.tabId);
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      return { ok: true, tab: tabInfo(tab) };
    }

    case "tabs.close": {
      const tab = await resolveTab(params.tabId);
      await chrome.tabs.remove(tab.id);
      return { ok: true, closedTabId: tab.id };
    }

    case "navigate": {
      const tab = await resolveTab(params.tabId);
      const url = requireHttpUrl(params.url);
      await chrome.tabs.update(tab.id, { url });
      const done = await waitForTabComplete(tab.id);
      return { ok: true, tab: tabInfo(done) };
    }

    case "back": {
      const tab = await resolveTab(params.tabId);
      await chrome.tabs.goBack(tab.id).catch(() => undefined);
      const done = await waitForTabComplete(tab.id);
      return { ok: true, tab: tabInfo(done) };
    }

    case "forward": {
      const tab = await resolveTab(params.tabId);
      await chrome.tabs.goForward(tab.id).catch(() => undefined);
      const done = await waitForTabComplete(tab.id);
      return { ok: true, tab: tabInfo(done) };
    }

    case "reload": {
      const tab = await resolveTab(params.tabId);
      await chrome.tabs.reload(tab.id);
      const done = await waitForTabComplete(tab.id);
      return { ok: true, tab: tabInfo(done) };
    }

    case "snapshot": {
      const tab = await resolveTab(params.tabId);
      await waitForTabComplete(tab.id, 8000).catch(() => undefined);
      const snap = await runInTab(tab.id, snapshotInPage, []);
      if (!snap) throw new Error("Could not read the page. Is it a normal web page (http/https)?");
      return { ok: true, tabId: tab.id, ...snap };
    }

    case "getText": {
      const tab = await resolveTab(params.tabId);
      return runInTab(tab.id, getTextInPage, [params.selector ? String(params.selector) : ""]);
    }

    case "click": {
      const tab = await resolveTab(params.tabId);
      const selector = requireSelector(params);
      const result = await runInTab(tab.id, clickInPage, [selector]);
      await new Promise((r) => setTimeout(r, 350));
      const fresh = await chrome.tabs.get(tab.id);
      return { ...result, tab: tabInfo(fresh) };
    }

    case "fill": {
      const tab = await resolveTab(params.tabId);
      const selector = requireSelector(params);
      return runInTab(tab.id, fillInPage, [selector, String(params.value ?? ""), params.submit === true]);
    }

    case "select": {
      const tab = await resolveTab(params.tabId);
      const selector = requireSelector(params);
      return runInTab(tab.id, selectInPage, [selector, String(params.value ?? "")]);
    }

    case "hover": {
      const tab = await resolveTab(params.tabId);
      const selector = requireSelector(params);
      return runInTab(tab.id, hoverInPage, [selector]);
    }

    case "pressKey": {
      const tab = await resolveTab(params.tabId);
      return runInTab(tab.id, pressKeyInPage, [String(params.key || "Enter")]);
    }

    case "scroll": {
      const tab = await resolveTab(params.tabId);
      return runInTab(tab.id, scrollInPage, [String(params.direction || "down"), Number(params.amount) || 0]);
    }

    case "waitFor": {
      const tab = await resolveTab(params.tabId);
      const text = String(params.text ?? "");
      const selector = params.selector ? String(params.selector) : "";
      if (!text && !selector) throw new Error("waitFor needs 'text' or 'selector'.");
      const timeoutMs = Math.min(Math.max(Number(params.timeoutMs) || 10000, 500), 60000);
      const started = Date.now();
      while (Date.now() - started < timeoutMs) {
        const res = await runInTab(tab.id, waitCheckInPage, [text, selector]).catch(() => null);
        if (res && res.found) return { ok: true, found: true, waitedMs: Date.now() - started, match: res.text };
        await new Promise((r) => setTimeout(r, 350));
      }
      throw new Error("Timed out after " + timeoutMs + "ms waiting for " + (selector ? "selector " + selector : "text " + JSON.stringify(text)));
    }

    case "evaluate": {
      const tab = await resolveTab(params.tabId);
      const res = await runInTab(tab.id, evaluateInPage, [String(params.expression ?? "undefined")], "MAIN");
      if (res && res.ok === false) throw new Error(res.error || "evaluate failed");
      return res || { ok: true, value: null };
    }

    case "screenshot": {
      const tab = await resolveTab(params.tabId);
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      await new Promise((r) => setTimeout(r, 300));
      const dataUrl = await chrome.captureVisibleTab(tab.windowId, { format: "png" });
      const fresh = await chrome.tabs.get(tab.id);
      return {
        ok: true,
        tabId: tab.id,
        base64Png: String(dataUrl || "").replace(/^data:image\/png;base64,/, ""),
        url: fresh.url || "",
        title: fresh.title || "",
      };
    }

    default:
      throw new Error("Unknown bridge command: " + command);
  }
}
