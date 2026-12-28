/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/platform/terminal/common/terminalDataBuffering.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import type { Event } from "../../../../base/common/event.js";
import type { IDisposable } from "../../../../base/common/lifecycle.js";
import { isString } from "../../../../base/common/types.js";
import type { IProcessDataEvent } from "./terminal.js";

interface TerminalDataBuffer extends IDisposable {
  data: string[];
  timeoutId: ReturnType<typeof setTimeout>;
}

export class TerminalDataBufferer implements IDisposable {
  private readonly _terminalBufferMap = new Map<string, TerminalDataBuffer>();

  constructor(private readonly _callback: (id: string, data: string) => void) {}

  dispose(): void {
    for (const buffer of this._terminalBufferMap.values()) {
      buffer.dispose();
    }
  }

  startBuffering(id: string, event: Event<string | IProcessDataEvent>, throttleBy = 5): IDisposable {
    const disposable = event((e: string | IProcessDataEvent) => {
      const data = isString(e) ? e : e.data;
      let buffer = this._terminalBufferMap.get(id);
      if (buffer) {
        buffer.data.push(data);
        return;
      }

      const timeoutId = setTimeout(() => this.flushBuffer(id), throttleBy);
      buffer = {
        data: [data],
        timeoutId,
        dispose: () => {
          clearTimeout(timeoutId);
          this.flushBuffer(id);
          disposable.dispose();
        },
      };
      this._terminalBufferMap.set(id, buffer);
    });
    return disposable;
  }

  stopBuffering(id: string): void {
    const buffer = this._terminalBufferMap.get(id);
    buffer?.dispose();
  }

  flushBuffer(id: string): void {
    const buffer = this._terminalBufferMap.get(id);
    if (buffer) {
      this._terminalBufferMap.delete(id);
      this._callback(id, buffer.data.join(""));
    }
  }
}
