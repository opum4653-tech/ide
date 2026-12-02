/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const viteExternal = (globalThis as unknown as { __vite_browser_external__?: Record<string, unknown> }).__vite_browser_external__;
if (viteExternal) {

  if (typeof viteExternal.fileURLToPath !== "function") {
    viteExternal.fileURLToPath = (): string => "";
  }
  if (typeof viteExternal.pathToFileURL !== "function") {
    viteExternal.pathToFileURL = (path: string): string => `file://${path ?? ""}`;
  }

  if (typeof viteExternal.createRequire !== "function") {
    viteExternal.createRequire = () => (id: string): unknown => {
      if (id === "node:events") {
        return { EventEmitter: class EventEmitter {} };
      }
      return undefined;
    };
  }
}

if (typeof (globalThis as Record<string, unknown>).global === "undefined") {
  (globalThis as Record<string, unknown>).global = globalThis;
}

if (typeof (globalThis as Record<string, unknown>).process === "undefined") {
  (globalThis as Record<string, unknown>).process = {
    env: {} as Record<string, string | undefined>,
    platform: "darwin",
    pid: 0,
    cwd: (): string => "/",
    homedir: (): string => "/",
    getMaxListeners: (): number => 0,
    setMaxListeners: (): void => undefined,
  };
}

const g = globalThis as Record<string, unknown>;
if (typeof g.Buffer === "undefined") {
  const emptyBuf = (len: number): unknown => {
    const u8 = new Uint8Array(len);
    const wrap: Record<string, unknown> = u8 as unknown as Record<string, unknown>;
    wrap.toString = (): string => "";
    wrap.write = (): number => 0;
    wrap.slice = (s?: number, e?: number): unknown => emptyBuf((e ?? len) - (s ?? 0));
    wrap.copy = (): number => 0;
    wrap.fill = (): unknown => wrap;
    wrap.equals = (): boolean => false;
    wrap.compare = (): number => 0;
    wrap.indexOf = (): number => -1;
    wrap.includes = (): boolean => false;
    wrap.readUInt32BE = (): number => 0;
    wrap.writeUInt32BE = (): number => 4;
    return wrap;
  };
  const BufferCtor = function Buffer(this: unknown, arg: unknown): unknown {
    if (typeof arg === "number") return emptyBuf(arg);
    if (ArrayBuffer.isView(arg as ArrayBufferLike)) return emptyBuf((arg as { length: number }).length);
    return emptyBuf(0);
  } as unknown as Record<string, unknown>;
  BufferCtor.from = (): unknown => emptyBuf(0);
  BufferCtor.alloc = (n: number): unknown => emptyBuf(n);
  BufferCtor.allocUnsafe = (n: number): unknown => emptyBuf(n);
  BufferCtor.allocUnsafeSlow = (n: number): unknown => emptyBuf(n);
  BufferCtor.isBuffer = (): boolean => false;
  BufferCtor.isAscii = (): boolean => true;
  BufferCtor.byteLength = (input: unknown): number => {
    if (typeof input === "string") return (input as string).length;
    if (ArrayBuffer.isView(input as ArrayBufferLike)) return (input as { length: number }).length;
    return 0;
  };
  BufferCtor.concat = (list: ArrayLike<unknown>): unknown => emptyBuf(list.length);
  BufferCtor.compare = (): number => 0;

  (BufferCtor as unknown as Record<symbol, unknown>)[Symbol.species] = BufferCtor;
  g.Buffer = BufferCtor;
}

export {};
