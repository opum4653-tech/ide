/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createElement, type ComponentType, type FunctionComponent, type ReactNode } from "react";
import type { SlotMap } from "@ninide/ui-slots";

export type PluginWidget<P = Record<string, unknown>> = ComponentType<{ props: P }>;

export class PluginWidgetRegistry {
  private readonly widgets = new Map<string, PluginWidget>();

  register<P>(type: string, component: PluginWidget<P>): void {
    if (this.widgets.has(type)) {
      throw new Error(`plugin-ui-host: widget already registered for type "${type}"`);
    }
    this.widgets.set(type, component as PluginWidget);
  }

  unregister(type: string): boolean {
    return this.widgets.delete(type);
  }

  resolve<P = Record<string, unknown>>(type: string): PluginWidget<P> | undefined {
    return this.widgets.get(type) as PluginWidget<P> | undefined;
  }

  types(): readonly string[] {
    return [...this.widgets.keys()];
  }

  clear(): void {
    this.widgets.clear();
  }
}

export type SlotKey = keyof SlotMap | PiExtensionUISlotKeyFallback;

export type PiExtensionUISlotKeyFallback =
  | "pi-ui-notify"
  | "pi-ui-select"
  | "pi-ui-confirm"
  | "pi-ui-set-status"
  | "pi-ui-set-working-indicator";

export interface SlotDispatcher {
  dispatch(slotKey: SlotKey, payload: Record<string, unknown>): Promise<void>;
}

export class ConsoleSlotDispatcher implements SlotDispatcher {
  async dispatch(slotKey: SlotKey, payload: Record<string, unknown>): Promise<void> {
    // eslint-disable-next-line no-console
    console.debug(`[plugin-ui-host] dispatch to slot "${slotKey}":`, payload);
  }
}

export class CompositeSlotDispatcher implements SlotDispatcher {
  constructor(private readonly children: readonly SlotDispatcher[]) {}

  async dispatch(slotKey: SlotKey, payload: Record<string, unknown>): Promise<void> {
    for (const child of this.children) {
      await child.dispatch(slotKey, payload);
    }
  }
}

export class PluginUIHost {
  constructor(
    public readonly widgets: PluginWidgetRegistry = new PluginWidgetRegistry(),
    public readonly dispatcher: SlotDispatcher = new ConsoleSlotDispatcher(),
  ) {}

  render<P = Record<string, unknown>>(type: string, props: P): ReactNode {
    const Widget = this.widgets.resolve<P>(type);
    if (!Widget) {

      void this.dispatcher.dispatch(type as SlotKey, props as Record<string, unknown>);
      return null;
    }

    return typeof Widget === "function"
      ? createElement(Widget as FunctionComponent<{ props: P }>, { props })
      : createElement(Widget, { props });
  }

  async forwardUIEvent(slotKey: SlotKey, payload: Record<string, unknown>): Promise<void> {
    await this.dispatcher.dispatch(slotKey, payload);
  }
}
