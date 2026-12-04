/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrowserToolSpec } from "./schemas";

const TAB_PROP = { type: "string", description: "Optional target tabId (defaults to active browser tab)" };

export const DEV_BROWSER_TOOL_SPECS: readonly BrowserToolSpec[] = [
  {
    name: "browser_hover",
    label: "Browser Hover",
    description: "Move mouse cursor over a DOM selector or (x, y) coordinates to trigger hover states/menus.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "CSS selector to hover" },
        x: { type: "number", description: "Viewport X coordinate" },
        y: { type: "number", description: "Viewport Y coordinate" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_drag",
    label: "Browser Drag",
    description: "Drag from source selector/(fromX, fromY) to destination selector/(toX, toY).",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        fromSelector: { type: "string", description: "Source CSS selector" },
        fromX: { type: "number" },
        fromY: { type: "number" },
        toSelector: { type: "string", description: "Destination CSS selector" },
        toX: { type: "number" },
        toY: { type: "number" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_upload_file",
    label: "Browser Upload File",
    description: "Attach local file(s) to an <input type='file'> selector (requires user confirmation).",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Target file input CSS selector" },
        filePaths: { type: "array", items: { type: "string" }, description: "Local file paths to attach" },
        tabId: TAB_PROP,
      },
      required: ["selector", "filePaths"],
    },
  },
  {
    name: "browser_set_viewport",
    label: "Browser Set Viewport & Emulation",
    description: "Emulate desktop/laptop/tablet/mobile viewport dimensions, DPR, touch, color scheme, or reset.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        preset: { type: "string", enum: ["desktop", "laptop", "tablet", "mobile"] },
        width: { type: "number", description: "Viewport width in px (0 = responsive auto)" },
        height: { type: "number", description: "Viewport height in px (0 = responsive auto)" },
        deviceScaleFactor: { type: "number" },
        mobile: { type: "boolean" },
        hasTouch: { type: "boolean" },
        colorScheme: { type: "string", enum: ["auto", "light", "dark"] },
        userAgent: { type: "string" },
        rotate: { type: "boolean" },
        reset: { type: "boolean" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_set_network_conditions",
    label: "Browser Set Network Conditions",
    description: "Throttle or simulate offline/3G network latency and throughput via CDP.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        preset: { type: "string", enum: ["online", "fast3g", "slow3g", "offline", "custom"] },
        latencyMs: { type: "number" },
        downloadKbps: { type: "number" },
        uploadKbps: { type: "number" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_response_body",
    label: "Browser Get Response Body",
    description: "Fetch the redacted HTTP response payload for a captured network requestId via CDP.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        requestId: { type: "string", description: "Network requestId from browser_get_network" },
        tabId: TAB_PROP,
      },
      required: ["requestId"],
    },
  },
  {
    name: "browser_get_styles",
    label: "Browser Get Styles & Box Model",
    description: "Inspect computed styles, matched CSS rules, box model spacing, attributes, and outerHTML.",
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
    name: "browser_highlight_element",
    label: "Browser Highlight Element",
    description: "Temporarily highlight a DOM element visually inside the live Chromium viewport.",
    access: "readonly",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "CSS selector to highlight" },
        x: { type: "number" },
        y: { type: "number" },
        durationMs: { type: "number", description: "Highlight duration ms (default 2500)" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_set_storage",
    label: "Browser Set Storage",
    description: "Set, remove, or clear localStorage/sessionStorage entries in the authorized tab.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["local", "session"] },
        action: { type: "string", enum: ["set", "remove", "clear"] },
        key: { type: "string" },
        value: { type: "string" },
        tabId: TAB_PROP,
      },
      required: ["kind", "action"],
    },
  },
  {
    name: "browser_clear_site_data",
    label: "Browser Clear Site Data",
    description: "Clear cookies, storage, and cache for the current or specified origin.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        origin: { type: "string", description: "Target origin (defaults to current tab origin)" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_wait_for_response",
    label: "Browser Wait For Response",
    description: "Wait until an HTTP response matching urlPattern finishes in CDP Network logs.",
    access: "readonly",
    executionMode: "sequential",
    timeoutMs: 35_000,
    parameters: {
      type: "object",
      properties: {
        urlPattern: { type: "string", description: "Substring to match request URL" },
        status: { type: "number", description: "Optional HTTP status code to require" },
        timeoutMs: { type: "number", description: "Timeout in ms (default 8000, max 30000)" },
        tabId: TAB_PROP,
      },
      required: ["urlPattern"],
    },
  },
  {
    name: "browser_open_devtools",
    label: "Browser Open DevTools",
    description: "Open or close Chromium's detached DevTools Inspector window for the target tab.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        open: { type: "boolean", description: "True to open, false to close, omit to toggle" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_review_audit",
    label: "Browser Review Audit",
    description: "Run an A-to-Z developer review covering runtime errors, failed requests, layout overflow, broken images, performance, accessibility, and SEO.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_page_source",
    label: "Browser Get Page Source",
    description: "Read the live HTML document outerHTML source code (redacted) loaded inside Chromium.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        maxLength: { type: "number", description: "Max characters to return (default 40000, max 80000)" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_list_page_resources",
    label: "Browser List Page Resources",
    description: "List all loaded HTML, JavaScript, CSS stylesheet, and asset resources via CDP Page.getResourceTree.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_get_resource_content",
    label: "Browser Get Resource Content",
    description: "Read the underlying source code of a loaded HTML, JavaScript, or CSS resource URL via CDP Page.getResourceContent.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Resource URL listed by browser_list_page_resources" },
        maxLength: { type: "number", description: "Max characters to return (default 32000, max 64000)" },
        tabId: TAB_PROP,
      },
      required: ["url"],
    },
  },
];
