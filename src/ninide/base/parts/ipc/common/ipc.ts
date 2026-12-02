/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * VS Code-aligned typed IPC channel & service proxy primitives
 * (`vs/base/parts/ipc/common/ipc` style).
 */

export interface IChannel {
  call<T = unknown>(command: string, arg?: unknown): Promise<T>;
}

export interface IServerChannel<TContext = unknown> {
  call<T = unknown>(ctx: TContext, command: string, arg?: unknown): Promise<T>;
}

export namespace ProxyChannel {
  export function fromService<TContext = unknown>(
    service: Record<string, (...args: any[]) => unknown>,
  ): IServerChannel<TContext> {
    return {
      async call<T>(_ctx: TContext, command: string, arg?: unknown): Promise<T> {
        const fn = service[command];
        if (typeof fn !== "function") {
          throw new Error(`ProxyChannel: command "${command}" not found on service`);
        }
        const args = Array.isArray(arg) ? arg : arg === undefined ? [] : [arg];
        return (await fn.apply(service, args)) as T;
      },
    };
  }

  export function toService<T extends object>(channel: IChannel): T {
    return new Proxy({} as T, {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined;
        return (...args: unknown[]) =>
          channel.call(prop, args.length <= 1 ? args[0] : args);
      },
    });
  }
}
