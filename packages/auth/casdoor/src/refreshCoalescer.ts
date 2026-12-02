/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { TokenResponse } from "./oidcAuth.ts";

export interface RefreshCoalescer {
  /**
   * 同步合并并执行 refresh。
   *
   * @param refreshKey 用于合并幂等的 key(默认 = refresh_token 字符串本身)
   * @param args 透传给 refreshFn 的参数(例如 http client、config)
   * @returns 新的 TokenResponse
   */
  (...args: unknown[]): Promise<TokenResponse>;
}

type AsyncFn<Args extends unknown[], R> = (...args: Args) => Promise<R>;

export function makeRefreshCoalescer<Args extends unknown[], R = TokenResponse>(
  refreshFn: AsyncFn<Args, R>,
  options?: {
     
    keyOf?: (...args: Args) => string;
  },
): RefreshCoalescer & { readonly inFlightCount: () => number } {
  const inFlight = new Map<string, Promise<R>>();
  const keyOf = options?.keyOf ?? ((...args: Args) => JSON.stringify(args[0]));

  const fn = (...args: unknown[]): Promise<R> => {
    const key = keyOf(...(args as Args));
    const existing = inFlight.get(key);
    if (existing) return existing;
    const promise = (async () => {
      try {
        return await refreshFn(...(args as Args));
      } finally {
        inFlight.delete(key);
      }
    })();
    inFlight.set(key, promise);
    return promise;
  };

  return Object.assign(fn, {
    inFlightCount: () => inFlight.size,
  }) as RefreshCoalescer & { readonly inFlightCount: () => number };
}
