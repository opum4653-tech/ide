/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Context, Service as CordisService } from '@cordisjs/core'

export type Branded<B> = string & { readonly __brand: B }

export function brand<B extends string>(value: string): Branded<B> {
  return value as Branded<B>
}

export class NinIDEService<T = unknown> extends CordisService<T> {
  static override provide: any = CordisService.provide

  constructor(ctx: Context, name?: string) {
    super(ctx, name ?? "ninide" as never)
  }
}

export interface Plugin {
  name?: string
  inject?: readonly string[]
  Config?: unknown
  apply(ctx: Context): void | Promise<void>
}

export function debug(ctx: Context, tag: string): (msg: string) => void {
  const target = (ctx as unknown as { logger?: { debug?: (t: string, m: string) => void } })
    .logger
  if (target?.debug) return (msg) => target.debug!(tag, msg)
  return (msg) => console.debug(`[${tag}]`, msg)
}

export function forEach<T>(
  ctx: Context,
  pick: (key: string) => boolean,
  handler: (svc: T, key: string) => void | (() => void),
): () => void {
  const disposers: Array<() => void> = []
  for (const key of Object.keys((ctx as unknown as { [k: string]: unknown }))) {
    if (!pick(key)) continue
    const out = handler((ctx as unknown as Record<string, T>)[key]!, key)
    if (typeof out === 'function') disposers.push(out)
  }
  return () => {
    for (const d of disposers) try { d() } catch {   }
  }
}

export { Context }
 
export * from '@cordisjs/core'

declare module '@cordisjs/core' {
  interface Events<C> {
    [event: string]: (...args: any[]) => any
    'pi/ready': (payload: { sessionId: string; cwd: string }) => void
    'pi/dispose': (payload: { sessionId: string }) => void
  }
}
