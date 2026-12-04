/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TAB_PROP, type BrowserToolSpec } from "./schemasCore";

export const BROWSER_EXTRA_SPECS: readonly BrowserToolSpec[] = [
  {
    name: "browser_scroll",
    label: "Browser Scroll",
    description: "Scroll the active viewport or a target scrollable container by deltaX/deltaY pixels.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        deltaX: { type: "number", description: "Horizontal pixel delta" },
        deltaY: { type: "number", description: "Vertical pixel delta (default 480)" },
        selector: { type: "string", description: "Optional scrollable container selector" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_screenshot",
    label: "Browser Screenshot",
    description: "Capture a PNG screenshot via CDP Page.captureScreenshot and save it safely.",
    access: "readonly",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        fullPage: { type: "boolean", description: "Capture beyond current viewport" },
        savePath: { type: "string", description: "Optional file path or relative name under ~/.ninide/browser/screenshots" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_element_info",
    label: "Browser Get Element Info",
    description: "Inspect tag, attributes, bounding rect, text, and computed styles for an element.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "CSS selector" },
        x: { type: "number", description: "Viewport X coordinate when selector omitted" },
        y: { type: "number", description: "Viewport Y coordinate when selector omitted" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_links",
    label: "Browser Get Links",
    description: "List anchor links on the current page cleanly.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max links (default 80)" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_forms",
    label: "Browser Get Forms",
    description: "List HTML forms and their fields, types, names, and required attributes.",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_get_page_metadata",
    label: "Browser Get Page Metadata",
    description: "Extract SEO & document metadata (title, canonical, headings, alt checks, meta tags).",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_get_network",
    label: "Browser Get Network",
    description: "Inspect redacted HTTP requests, status codes, timings, and failures from CDP Network.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max recent entries (default 50)" },
        statusMin: { type: "number", description: "Filter by minimum HTTP status code" },
        failedOnly: { type: "boolean", description: "Only return failed or >=400 requests" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_console",
    label: "Browser Get Console",
    description: "Inspect redacted console logs and warnings recorded in the tab.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        level: { type: "string", enum: ["log", "info", "warn", "error", "debug"] },
        limit: { type: "number", description: "Max recent entries (default 60)" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_performance",
    label: "Browser Get Performance",
    description: "Collect real Chromium navigation timings, paints, LCP (when present), and CDP metrics.",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_get_storage",
    label: "Browser Get Storage",
    description: "Inspect localStorage and sessionStorage keys with secret/token values redacted.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["local", "session", "both"] },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_cookies",
    label: "Browser Get Cookies",
    description: "Inspect cookie names and security flags for the current origin (cookie values always redacted).",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_download",
    label: "Browser Download",
    description: "Trigger a user-confirmed safe download into the system Downloads directory.",
    access: "write",
    executionMode: "sequential",
    timeoutMs: 60_000,
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Direct http/https file URL to download" },
        tabId: TAB_PROP,
      },
      required: ["url"],
    },
  },
  {
    name: "browser_find_in_page",
    label: "Browser Find In Page",
    description: "Search visible text inside the active tab using Chromium's native find-in-page.",
    access: "readonly",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search string" },
        forward: { type: "boolean", description: "Search forward (default true)" },
        tabId: TAB_PROP,
      },
      required: ["query"],
    },
  },
  {
    name: "browser_execute_script",
    label: "Browser Execute Script",
    description: "Evaluate JavaScript inside the target tab context via CDP Runtime.evaluate and return JSON result.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        script: { type: "string", description: "JavaScript body (can use return ...)" },
        tabId: TAB_PROP,
      },
      required: ["script"],
    },
  },
  {
    name: "browser_wait_for_navigation",
    label: "Browser Wait For Navigation",
    description: "Wait until page load completes and an optional CSS selector appears.",
    access: "readonly",
    executionMode: "sequential",
    timeoutMs: 35_000,
    parameters: {
      type: "object",
      properties: {
        timeoutMs: { type: "number", description: "Timeout in milliseconds (default 8000, max 30000)" },
        selector: { type: "string", description: "Optional CSS selector to wait for" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_page_errors",
    label: "Browser Get Page Errors",
    description: "Inspect uncaught runtime exceptions and page errors collected from the tab.",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
];
