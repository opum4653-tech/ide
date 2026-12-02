/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useRendererContributions, useRendererSlot } from "@/lib/runtime/rendererPluginRuntime";
import { RendererSlotView, type PluginCommandPayload } from "@ninide/ui-workbench";
import { useSlotPayloads } from "@ninide/ui-runtime/client";

export interface UsePluginSlotsArgs {
  pluginCommandsRef?: unknown;
}

export interface UsePluginSlotsResult {
  pluginComposerContributions: ReturnType<typeof useRendererContributions>;
  pluginComposerSlots: ReturnType<typeof useRendererSlot>;
  pluginToolbarActions: ReturnType<
    typeof useSlotPayloads<{
      id: string;
      label: string;
      icon?: React.ReactNode;
      description?: string;
      insertText?: string;
      placeholder?: string;
      onClick?: (ctx: { insertText: (text: string) => void }) => void;
      onActivate?: () => void;
    }>
  >;
  pluginCommands: readonly PluginCommandPayload[];
}

export function usePluginSlots(_args: UsePluginSlotsArgs = {}): UsePluginSlotsResult {
  const pluginComposerContributions = useRendererContributions("composer");
  const pluginComposerSlots = useRendererSlot("conversation.input.dock");

  const pluginToolbarActions = useSlotPayloads<{
    id: string;
    label: string;
    icon?: React.ReactNode;
    description?: string;
    insertText?: string;
    placeholder?: string;
    onClick?: (ctx: { insertText: (text: string) => void }) => void;
    onActivate?: () => void;
  }>("composer.toolbar.action");

  const pluginCommands = useSlotPayloads<PluginCommandPayload>("plugin.command");

  return { pluginComposerContributions, pluginComposerSlots, pluginToolbarActions, pluginCommands };
}
