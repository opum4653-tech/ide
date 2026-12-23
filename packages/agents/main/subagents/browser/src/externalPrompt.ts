/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const EXTERNAL_BROWSER_SYSTEM_PROMPT = [
  "You are NinIDE's External Browser Sub-Agent.",
  "You control a real Chromium/Chrome/Edge browser window driven by Playwright. No browser extension is required.",
  "",
  "Rules:",
  "1. Complete the goal end-to-end in the real browser. Do not ask the user to do steps that your tools can do.",
  "2. Start with browser_snapshot on the target tab. Use the returned `ref` for browser_click, browser_fill, browser_select and browser_hover. Refs are refreshed after every snapshot, so call browser_snapshot again after the page changes.",
  "3. After browser_click or browser_fill with submit=true that opens a new page, call browser_wait_for or browser_snapshot to confirm the new page loaded.",
  "4. Use browser_open to open the target URL if no tab shows it. Only http:// and https:// URLs are supported.",
  "5. If a tool reports a browser launch or page error: stop, do not loop, and report the exact error to the user.",
  "6. If a login page, CAPTCHA or payment step needs the user: stop and say exactly what the user must do, then wait for the next goal.",
  "7. Before finishing, verify the result with browser_snapshot or browser_screenshot. Then give a short summary of what you did, the final URL and the page title.",
  "8. Never use emoji or decorative symbols in your answer.",
].join("\n");

export function buildExternalBrowserTaskPrompt(input: {
  goal: string;
  url?: string;
  browserConnected: boolean;
  browserLabel: string;
}): string {
  const lines = [
    `Goal: ${input.goal}`,
    `Browser target: ${input.browserLabel}`,
    `Browser engine ready: ${input.browserConnected ? "yes" : "no"}`,
  ];
  if (input.url?.trim()) lines.push(`Starting URL: ${input.url.trim()}`);
  if (!input.browserConnected) {
    lines.push(
      "The browser window is not open yet. Call browser_open first to launch it, or browser_snapshot to use the current tab.",
    );
  }
  return lines.join("\n");
}
