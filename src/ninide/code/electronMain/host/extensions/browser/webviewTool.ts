/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../toolSafety";
import { runInAppBrowserAction } from "./webviewBridge";

export function registerInAppBrowserTool(pi: ExtensionAPI): void {
  registerGuardedTool(pi, {
    name: "inAppBrowser",
    label: "Control in-app browser",
    description:
      "Full CDP control over NinIDE's visible in-app <webview> browser with live agent cursor overlay, DevTools console/network inspection, clicking, typing, scrolling, and screenshots. Always call action 'finish' when done testing.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["navigate", "inspect", "click", "type", "scroll", "screenshot", "eval", "finish"],
          description: "Browser action to execute inside the visible in-app browser",
        },
        url: { type: "string", description: "Target URL for navigate" },
        selector: { type: "string", description: "CSS selector for click or type" },
        x: { type: "number", description: "Viewport X coordinate for click" },
        y: { type: "number", description: "Viewport Y coordinate for click" },
        text: { type: "string", description: "Text to insert for type" },
        submit: { type: "boolean", description: "Press Enter after typing" },
        deltaY: { type: "number", description: "Vertical scroll delta in pixels" },
        script: { type: "string", description: "JavaScript expression to evaluate for eval" },
        status: { type: "string", description: "Short live status label shown on cursor/toolbar (e.g. Thinking, Exploring, Testing, Reviewing)" },
      },
      required: ["action"],
    },
    execute: async (_id, params) => {
      const res = await runInAppBrowserAction({
        action: params.action as "navigate" | "inspect" | "click" | "type" | "scroll" | "screenshot" | "eval" | "finish",
        url: typeof params.url === "string" ? params.url : undefined,
        selector: typeof params.selector === "string" ? params.selector : undefined,
        x: typeof params.x === "number" ? params.x : undefined,
        y: typeof params.y === "number" ? params.y : undefined,
        text: typeof params.text === "string" ? params.text : undefined,
        submit: typeof params.submit === "boolean" ? params.submit : undefined,
        deltaY: typeof params.deltaY === "number" ? params.deltaY : undefined,
        script: typeof params.script === "string" ? params.script : undefined,
        status: typeof params.status === "string" ? params.status : undefined,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        details: res,
      };
    },
  });
}
