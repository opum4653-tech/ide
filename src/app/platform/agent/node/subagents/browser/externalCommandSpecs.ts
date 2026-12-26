/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ExternalBrowserCommandSpec {
  name: string;
  action: string;
  description: string;
  parameters: Record<string, unknown>;
}

const tabId = {
  type: "number",
  description: "Optional tab id from browser_list_tabs. Defaults to the active tab.",
};
const ref = {
  type: "string",
  description: "Element ref from the latest browser_snapshot (for example \"12\").",
};
const selector = {
  type: "string",
  description: "CSS selector. Prefer ref from browser_snapshot when available.",
};

export const EXTERNAL_BROWSER_COMMAND_SPECS: ExternalBrowserCommandSpec[] = [
  {
    name: "browser_list_tabs",
    action: "tabs_list",
    description: "List all open tabs in the external browser (tabId, url, title, active).",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "browser_open",
    action: "open",
    description:
      "Open an http(s) URL in a new tab of the Playwright-driven real browser. Starts the browser if it is closed.",
    parameters: {
      type: "object",
      properties: { url: { type: "string", description: "http:// or https:// URL to open." } },
      required: ["url"],
    },
  },
  {
    name: "browser_activate_tab",
    action: "activate_tab",
    description: "Activate and focus an open tab.",
    parameters: { type: "object", properties: { tabId }, required: ["tabId"] },
  },
  {
    name: "browser_close_tab",
    action: "close_tab",
    description: "Close an open tab.",
    parameters: { type: "object", properties: { tabId }, required: ["tabId"] },
  },
  {
    name: "browser_navigate",
    action: "navigate",
    description: "Navigate a tab to an http(s) URL and wait until the page finishes loading.",
    parameters: {
      type: "object",
      properties: { url: { type: "string" }, tabId },
      required: ["url"],
    },
  },
  {
    name: "browser_back",
    action: "back",
    description: "Go back in the tab history.",
    parameters: { type: "object", properties: { tabId } },
  },
  {
    name: "browser_forward",
    action: "forward",
    description: "Go forward in the tab history.",
    parameters: { type: "object", properties: { tabId } },
  },
  {
    name: "browser_reload",
    action: "reload",
    description: "Reload the tab and wait for the page to finish loading.",
    parameters: { type: "object", properties: { tabId } },
  },
  {
    name: "browser_snapshot",
    action: "snapshot",
    description:
      "Read the active tab: URL, title, headings, visible text excerpt, and interactive elements with refs. Refs are refreshed on every snapshot.",
    parameters: { type: "object", properties: { tabId } },
  },
  {
    name: "browser_get_text",
    action: "get_text",
    description: "Return visible text of the page or of a CSS selector.",
    parameters: { type: "object", properties: { selector, tabId } },
  },
  {
    name: "browser_click",
    action: "click",
    description: "Click an element by ref or CSS selector.",
    parameters: { type: "object", properties: { ref, selector, tabId } },
  },
  {
    name: "browser_fill",
    action: "fill",
    description:
      "Fill an input, textarea or contenteditable element by ref or CSS selector. Set submit=true to submit its form.",
    parameters: {
      type: "object",
      properties: { ref, selector, value: { type: "string" }, submit: { type: "boolean" }, tabId },
      required: ["value"],
    },
  },
  {
    name: "browser_select",
    action: "select",
    description: "Choose an option in a <select> element by value or visible label.",
    parameters: {
      type: "object",
      properties: { ref, selector, value: { type: "string" }, tabId },
      required: ["value"],
    },
  },
  {
    name: "browser_hover",
    action: "hover",
    description: "Move the mouse over an element (for menus and tooltips).",
    parameters: { type: "object", properties: { ref, selector, tabId } },
  },
  {
    name: "browser_press_key",
    action: "press_key",
    description: "Press a keyboard key on the focused element, for example Enter or Escape.",
    parameters: {
      type: "object",
      properties: { key: { type: "string" }, tabId },
      required: ["key"],
    },
  },
  {
    name: "browser_scroll",
    action: "scroll",
    description: "Scroll the page. Direction: down (default), up, top or bottom.",
    parameters: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["down", "up", "top", "bottom"] },
        amount: { type: "number", description: "Pixels to scroll. Defaults to about one screen." },
        tabId,
      },
    },
  },
  {
    name: "browser_wait_for",
    action: "wait_for",
    description: "Wait until text or a CSS selector appears on the page (default timeout 10 seconds).",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string" },
        selector: { type: "string" },
        timeoutMs: { type: "number" },
        tabId,
      },
    },
  },
  {
    name: "browser_evaluate",
    action: "evaluate",
    description:
      "Run a JavaScript expression in the page and return its JSON value. Use for reading data or state that the snapshot does not show.",
    parameters: {
      type: "object",
      properties: { expression: { type: "string" }, tabId },
      required: ["expression"],
    },
  },
  {
    name: "browser_screenshot",
    action: "screenshot",
    description: "Capture a screenshot of the active tab and return its saved path plus the image.",
    parameters: { type: "object", properties: { tabId } },
  },
];
