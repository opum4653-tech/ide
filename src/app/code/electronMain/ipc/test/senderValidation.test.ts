/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { BrowserWindow, IpcMainInvokeEvent } from "electron";
import { describe, expect, it } from "vitest";
import { assertMainFrameSender, assertPlainRecordOrUndefined } from "../senderValidation";

function makeWindowAndEvent(overrides?: {
  destroyed?: boolean;
  differentFrame?: boolean;
  missingFrame?: boolean;
  differentWebContents?: boolean;
  nullWindow?: boolean;
}) {
  const mainFrame = { routingId: 1 };
  const webContents = { mainFrame };
  const win = overrides?.nullWindow
    ? null
    : ({
        isDestroyed: () => Boolean(overrides?.destroyed),
        webContents,
      } as unknown as BrowserWindow);

  const event = {
    senderFrame: overrides?.missingFrame
      ? null
      : overrides?.differentFrame
        ? { routingId: 2 }
        : mainFrame,
    sender: overrides?.differentWebContents ? { mainFrame: { routingId: 99 } } : webContents,
  } as unknown as IpcMainInvokeEvent;

  return { getWindow: () => win, event };
}

describe("IPC senderValidation", () => {
  it("allows calls originating from the active main window mainFrame", () => {
    const { getWindow, event } = makeWindowAndEvent();
    expect(() => assertMainFrameSender(event, getWindow, "browser:get-state")).not.toThrow();
  });

  it("rejects calls when window is unavailable or destroyed", () => {
    const missing = makeWindowAndEvent({ nullWindow: true });
    expect(() => assertMainFrameSender(missing.event, missing.getWindow, "browser:eval-console")).toThrow(
      /main window unavailable/,
    );

    const destroyed = makeWindowAndEvent({ destroyed: true });
    expect(() => assertMainFrameSender(destroyed.event, destroyed.getWindow, "browser:eval-console")).toThrow(
      /main window unavailable/,
    );
  });

  it("rejects calls from subframes, missing frames, or foreign webContents", () => {
    const subframe = makeWindowAndEvent({ differentFrame: true });
    expect(() => assertMainFrameSender(subframe.event, subframe.getWindow, "agent:runtime-config-update")).toThrow(
      /main frame required/,
    );

    const missingFrame = makeWindowAndEvent({ missingFrame: true });
    expect(() => assertMainFrameSender(missingFrame.event, missingFrame.getWindow, "workspace:analyze")).toThrow(
      /main frame required/,
    );

    const foreignWc = makeWindowAndEvent({ differentWebContents: true });
    expect(() => assertMainFrameSender(foreignWc.event, foreignWc.getWindow, "session:undo-file")).toThrow(
      /webContents mismatch/,
    );
  });

  it("validates plain record payloads and rejects arrays or primitives", () => {
    expect(assertPlainRecordOrUndefined(undefined, "test")).toEqual({});
    expect(assertPlainRecordOrUndefined(null, "test")).toEqual({});
    expect(assertPlainRecordOrUndefined({ tabId: "t1" }, "test")).toEqual({ tabId: "t1" });
    expect(() => assertPlainRecordOrUndefined(["bad"], "test")).toThrow(/expected plain object/);
    expect(() => assertPlainRecordOrUndefined("bad", "test")).toThrow(/expected plain object/);
    expect(() => assertPlainRecordOrUndefined(42, "test")).toThrow(/expected plain object/);
  });
});
