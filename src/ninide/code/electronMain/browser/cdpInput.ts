/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";

const KEY_DEFS: Record<string, { code: string; windowsVirtualKeyCode: number; text?: string }> = {
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Tab: { code: "Tab", windowsVirtualKeyCode: 9 },
  Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
  Backspace: { code: "Backspace", windowsVirtualKeyCode: 8 },
  Delete: { code: "Delete", windowsVirtualKeyCode: 46 },
  ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowUp: { code: "ArrowUp", windowsVirtualKeyCode: 38 },
  ArrowLeft: { code: "ArrowLeft", windowsVirtualKeyCode: 37 },
  ArrowRight: { code: "ArrowRight", windowsVirtualKeyCode: 39 },
  Home: { code: "Home", windowsVirtualKeyCode: 36 },
  End: { code: "End", windowsVirtualKeyCode: 35 },
  PageUp: { code: "PageUp", windowsVirtualKeyCode: 33 },
  PageDown: { code: "PageDown", windowsVirtualKeyCode: 34 },
  Space: { code: "Space", windowsVirtualKeyCode: 32, text: " " },
};

export async function dispatchCdpMouseClick(
  wc: WebContents,
  x: number,
  y: number,
  button: "left" | "right" | "middle" = "left",
  clickCount = 1,
): Promise<void> {
  await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0 });
  await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount });
  await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount });
}

export async function dispatchCdpMouseWheel(
  wc: WebContents,
  x: number,
  y: number,
  deltaX: number,
  deltaY: number,
): Promise<void> {
  await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0 });
  await wc.debugger.sendCommand("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x,
    y,
    deltaX,
    deltaY,
  });
}

export async function dispatchCdpKeyCombo(wc: WebContents, rawCombo: string): Promise<void> {
  const parts = rawCombo.split("+").map((p) => p.trim()).filter(Boolean);
  const mainKey = parts.length > 0 ? parts[parts.length - 1]! : rawCombo;
  let modifiers = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    const m = parts[i]!.toLowerCase();
    if (m === "alt") modifiers |= 1;
    else if (m === "control" || m === "ctrl") modifiers |= 2;
    else if (m === "meta" || m === "cmd" || m === "command") modifiers |= 4;
    else if (m === "shift") modifiers |= 8;
  }

  const info = KEY_DEFS[mainKey] ?? {
    code: mainKey.length === 1 ? `Key${mainKey.toUpperCase()}` : mainKey,
    windowsVirtualKeyCode: mainKey.length === 1 ? mainKey.toUpperCase().charCodeAt(0) : 0,
    text: modifiers === 0 && mainKey.length === 1 ? mainKey : undefined,
  };

  await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
    type: info.text ? "keyDown" : "rawKeyDown",
    key: mainKey,
    code: info.code,
    modifiers,
    windowsVirtualKeyCode: info.windowsVirtualKeyCode,
    nativeVirtualKeyCode: info.windowsVirtualKeyCode,
    ...(info.text ? { text: info.text } : {}),
  });
  await wc.debugger.sendCommand("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: mainKey,
    code: info.code,
    modifiers,
    windowsVirtualKeyCode: info.windowsVirtualKeyCode,
    nativeVirtualKeyCode: info.windowsVirtualKeyCode,
  });
}
