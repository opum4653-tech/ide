/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolAccessLevel } from "../toolSafety";

export interface BrowserToolSpec {
  name: string;
  label: string;
  description: string;
  access: ToolAccessLevel;
  executionMode: "parallel" | "sequential";
  timeoutMs?: number;
  parameters: {
    type: "object";
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };
}

export const TAB_PROP = { type: "string", description: "Optional target tabId (defaults to active browser tab)" };

export const BROWSER_CORE_SPECS: readonly BrowserToolSpec[] = [
  {
    name: "browser_navigate",
    label: "Browser Navigate",
    description: "Navigate the active or specified NinIDE Browser tab to an http/https URL or search query.",
    access: "write",
    executionMode: "sequential",
    timeoutMs: 45_000,
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target http/https URL or search query" },
        tabId: TAB_PROP,
      },
      required: ["url"],
    },
  },
  {
    name: "browser_go_back",
    label: "Browser Go Back",
    description: "Navigate backward one entry in the tab navigation history.",
    access: "write",
    executionMode: "sequential",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_go_forward",
    label: "Browser Go Forward",
    description: "Navigate forward one entry in the tab navigation history.",
    access: "write",
    executionMode: "sequential",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_reload",
    label: "Browser Reload",
    description: "Reload the current page cleanly (optionally ignoring cache).",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        tabId: TAB_PROP,
        ignoreCache: { type: "boolean", description: "Hard reload bypassing cache" },
      },
    },
  },
  {
    name: "browser_new_tab",
    label: "Browser New Tab",
    description: "Open a new NinIDE Browser tab in the specified isolated profile (agent, user, or ephemeral).",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "Optional initial URL (default about:blank)" },
        profile: { type: "string", enum: ["agent", "user", "ephemeral"], description: "Session partition profile" },
        activate: { type: "boolean", description: "Switch focus to the new tab immediately (default true)" },
      },
    },
  },
  {
    name: "browser_switch_tab",
    label: "Browser Switch Tab",
    description: "Switch focus to a specific NinIDE Browser tab by tabId.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: { tabId: { type: "string", description: "Target tabId from browser_get_tabs" } },
      required: ["tabId"],
    },
  },
  {
    name: "browser_close_tab",
    label: "Browser Close Tab",
    description: "Close an open NinIDE Browser tab cleanly and release its WebContentsView and CDP session.",
    access: "write",
    executionMode: "sequential",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_get_tabs",
    label: "Browser Get Tabs",
    description: "List all open NinIDE Browser tabs, URLs, titles, active state, and profile isolation.",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "browser_get_snapshot",
    label: "Browser Get Snapshot",
    description: "Capture interactive elements with selectors/coordinates, viewport geometry, visible text excerpt, and human-gate signals.",
    access: "readonly",
    executionMode: "parallel",
    parameters: { type: "object", properties: { tabId: TAB_PROP } },
  },
  {
    name: "browser_get_dom",
    label: "Browser Get DOM",
    description: "Inspect sanitized DOM outerHTML and text inside the page or matching CSS selector.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        tabId: TAB_PROP,
        selector: { type: "string", description: "Optional CSS selector root" },
        maxLength: { type: "number", description: "Max outerHTML chars (default 24000, max 48000)" },
      },
    },
  },
  {
    name: "browser_get_accessibility_tree",
    label: "Browser Get Accessibility Tree",
    description: "Retrieve Chromium CDP accessibility roles, labels, values, and hierarchy.",
    access: "readonly",
    executionMode: "parallel",
    parameters: {
      type: "object",
      properties: {
        tabId: TAB_PROP,
        maxNodes: { type: "number", description: "Max AX nodes returned (default 120)" },
      },
    },
  },
  {
    name: "browser_click",
    label: "Browser Click",
    description: "Scroll an element into view if needed and dispatch a real mouse click via CDP.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "CSS selector to click" },
        x: { type: "number", description: "Viewport X coordinate" },
        y: { type: "number", description: "Viewport Y coordinate" },
        button: { type: "string", enum: ["left", "right", "middle"], description: "Mouse button (default left)" },
        tabId: TAB_PROP,
      },
    },
  },
  {
    name: "browser_type",
    label: "Browser Type",
    description: "Focus an element and type text keystroke-by-keystroke, optionally submitting Enter.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        text: { type: "string", description: "Text to type" },
        selector: { type: "string", description: "Optional CSS selector to click first" },
        clear: { type: "boolean", description: "Clear existing value before typing" },
        submit: { type: "boolean", description: "Press Enter after typing" },
        tabId: TAB_PROP,
      },
      required: ["text"],
    },
  },
  {
    name: "browser_fill",
    label: "Browser Fill",
    description: "Fill an input or textarea value and dispatch React/DOM input & change events.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Target input/textarea CSS selector" },
        value: { type: "string", description: "Value to assign" },
        submit: { type: "boolean", description: "Press Enter after filling" },
        tabId: TAB_PROP,
      },
      required: ["selector", "value"],
    },
  },
  {
    name: "browser_select",
    label: "Browser Select",
    description: "Select an option inside an HTML <select> element by value or label.",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        selector: { type: "string", description: "Target <select> CSS selector" },
        value: { type: "string", description: "Option value" },
        label: { type: "string", description: "Option visible text" },
        tabId: TAB_PROP,
      },
      required: ["selector"],
    },
  },
  {
    name: "browser_press_key",
    label: "Browser Press Key",
    description: "Dispatch keyboard keyDown/keyUp event (Enter, Tab, Escape, ArrowDown, etc.).",
    access: "write",
    executionMode: "sequential",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "Key name e.g. Enter, Tab, Escape, ArrowDown" },
        selector: { type: "string", description: "Optional selector to focus before key press" },
        tabId: TAB_PROP,
      },
      required: ["key"],
    },
  },
];
