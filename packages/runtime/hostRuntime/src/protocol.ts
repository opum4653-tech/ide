/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { Readable } from "node:stream";
import { MAX_HOST_STDIN_LINE_BYTES } from "@ninide/shared-error-codes";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  error: {
    code: number;
    message: string;
    data?: { errorCode?: string; details?: unknown };
  };
}

export interface JsonRpcSuccessResponse<T = unknown> {
  jsonrpc: "2.0";
  id: string | number | null;
  result: T;
}

export type JsonRpcResponse<T = unknown> = JsonRpcSuccessResponse<T> | JsonRpcErrorResponse;

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params: unknown;
}

export type NdjsonSource = Readable | { getReader(): { read(): Promise<{ value?: Uint8Array; done: boolean }>; releaseLock?(): void } };

function isWebStream(stream: NdjsonSource): stream is { getReader(): { read(): Promise<{ value?: Uint8Array; done: boolean }>; releaseLock?(): void } } {
  return typeof (stream as { getReader?: unknown }).getReader === "function";
}

export async function* readNdjsonFrames(stream: NdjsonSource): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8", { fatal: false });

  if (isWebStream(stream)) {
    const reader = stream.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    let pending = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        let newline: number;
        while ((newline = pending.indexOf("\n")) >= 0) {
          let frame = pending.slice(0, newline);
          pending = pending.slice(newline + 1);
          if (frame.endsWith("\r")) frame = frame.slice(0, -1);
          if (frame.length > 0) yield frame;
        }
      }
      pending += decoder.decode();
      if (pending.length > 0) yield pending;
    } finally {
      reader.releaseLock();
    }
    return;
  }

  const queue: string[] = [];
  let waiter: (() => void) | null = null;
  let ended = false;
  let error: Error | null = null;

  const onData = (chunk: Buffer | string): void => {
    queue.push(typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true }));
    if (waiter) {
      const w = waiter;
      waiter = null;
      w();
    }
  };
  const onEnd = (): void => {
    ended = true;
    if (waiter) {
      const w = waiter;
      waiter = null;
      w();
    }
  };
  const onError = (err: Error): void => {
    error = err;
    ended = true;
    if (waiter) {
      const w = waiter;
      waiter = null;
      w();
    }
  };

  stream.on("data", onData);
  stream.on("end", onEnd);
  stream.on("error", onError);
  stream.on("close", onEnd);

  try {
    let pending = "";
    while (true) {
      while (queue.length > 0) {
        pending += queue.shift() as string;
        let newline: number;
        while ((newline = pending.indexOf("\n")) >= 0) {
          let frame = pending.slice(0, newline);
          pending = pending.slice(newline + 1);
          if (frame.endsWith("\r")) frame = frame.slice(0, -1);
          if (frame.length > 0) yield frame;
        }
      }
      if (error) throw error;
      if (ended) {
        pending += decoder.decode();
        if (pending.length > 0) yield pending;
        return;
      }
      await new Promise<void>((resolve) => {
        waiter = resolve;
      });
    }
  } finally {
    stream.off("data", onData);
    stream.off("end", onEnd);
    stream.off("error", onError);
    stream.off("close", onEnd);
  }
}

export { stripProxyEnv } from "@ninide/shared-error-codes";

export { MAX_HOST_STDIN_LINE_BYTES };

export function formatRequest(request: JsonRpcRequest): string {
  return `${JSON.stringify(request)}\n`;
}
