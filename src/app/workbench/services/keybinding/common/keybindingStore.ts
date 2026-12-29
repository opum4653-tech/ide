/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Manages default + user keybindings using VS Code's KeybindingsRegistry and KeybindingResolver.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root for license information.
 *--------------------------------------------------------------------------------------------*/

import { KeyCodeChord } from "monaco-editor/esm/vs/base/common/keybindings";
import { KeybindingResolver, type ResultKind } from "monaco-editor/esm/vs/platform/keybinding/common/keybindingResolver";
import { KeybindingsRegistry } from "monaco-editor/esm/vs/platform/keybinding/common/keybindingsRegistry";
import { ResolvedKeybindingItem } from "monaco-editor/esm/vs/platform/keybinding/common/resolvedKeybindingItem";
import { USLayoutResolvedKeybinding } from "monaco-editor/esm/vs/platform/keybinding/common/usLayoutResolvedKeybinding";
import { OS } from "monaco-editor/esm/vs/base/common/platform";
import type { ContextKeyExpression, IContext } from "monaco-editor/esm/vs/platform/contextkey/common/contextkey";
import {
  describeDynamicModelCommand,
  ensureDefaultKeybindingsRegistered,
  parseModelCommandId,
  WORKBENCH_COMMAND_CATALOG,
  type KeybindingCategory,
  type KeybindingCommandDescriptor,
} from "./keybindingCatalog";
import { chordFromKeyboardEvent, formatChordsUserSettings, parseUserKeybinding } from "./keybindingIo";

export interface UserKeybindingRule {
  key: string;
  command: string;
}

export interface KeybindingEntryView {
  commandId: string;
  title: string;
  category: KeybindingCategory;
  description: string;
  keywords: string;
  editable: boolean;
  label: string;
  userKey: string;
  defaultLabel: string;
  source: "default" | "user" | "unbound" | "builtin";
}

export interface KeybindingConflict {
  commandId: string;
  title: string;
  category: KeybindingCategory;
  label: string;
}

export type KeybindingCommandHandler = () => boolean | void | Promise<unknown>;

interface RegisteredHandler {
  id: number;
  commandId: string;
  handler: KeybindingCommandHandler;
  when?: () => boolean;
}

const USER_RULES_STORAGE_KEY = "app.keybindings.userRules";
const LEGACY_SHORTCUTS_STORAGE_KEY = "app.shortcuts";
const PERSIST_NAMESPACE = "keybindings";
const PERSIST_KEY = "userRules";

const NULL_CONTEXT: IContext & { contextMatchesRules(rules: ContextKeyExpression | undefined): boolean } = {
  getValue: () => undefined,
  contextMatchesRules: (rules) => (rules ? rules.evaluate(NULL_CONTEXT) : true),
};

function readLocalUserRules(): UserKeybindingRule[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(USER_RULES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is UserKeybindingRule =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as UserKeybindingRule).command === "string" &&
        typeof (item as UserKeybindingRule).key === "string",
    );
  } catch {
    return [];
  }
}

function writeLocalUserRules(rules: readonly UserKeybindingRule[]): void {
  if (typeof window === "undefined") return;
  try {
    if (rules.length === 0) {
      window.localStorage.removeItem(USER_RULES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(USER_RULES_STORAGE_KEY, JSON.stringify(rules));
    }
  } catch {
    // ignore quota errors
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

class KeybindingStoreImpl {
  private userRules: UserKeybindingRule[] = [];
  private resolver: KeybindingResolver;
  private defaultItems: ResolvedKeybindingItem[] = [];
  private defaultByCommand = new Map<string, ResolvedKeybindingItem>();
  private catalogByCommand = new Map<string, KeybindingCommandDescriptor>();
  private dynamicGroups = new Map<string, readonly KeybindingCommandDescriptor[]>();
  private dynamicByCommand = new Map<string, KeybindingCommandDescriptor>();
  private listeners = new Set<() => void>();
  private handlers: RegisteredHandler[] = [];
  private nextHandlerId = 1;
  private recordingCommandId: string | null = null;
  private hydratedSqlite = false;
  private cachedEntries: KeybindingEntryView[] | null = null;

  constructor() {
    ensureDefaultKeybindingsRegistered();
    for (const desc of WORKBENCH_COMMAND_CATALOG) {
      this.catalogByCommand.set(desc.id, desc);
    }
    this.userRules = readLocalUserRules();
    this.rebuildDefaultItems();
    this.resolver = this.buildResolver();
    this.syncLegacyStorage();
    void this.hydrateFromSqlite();
  }

  private rebuildDefaultItems(): void {
    const rawDefaults = KeybindingsRegistry.getDefaultKeybindings();
    this.defaultItems = [];
    this.defaultByCommand.clear();
    for (const item of rawDefaults) {
      if (!item.keybinding) continue;
      const resolved = new USLayoutResolvedKeybinding(item.keybinding.chords, OS);
      const entry = new ResolvedKeybindingItem(
        resolved,
        item.command,
        item.commandArgs,
        item.when,
        true,
        item.extensionId,
        item.isBuiltinExtension,
      );
      this.defaultItems.push(entry);
      if (!this.defaultByCommand.has(item.command)) {
        this.defaultByCommand.set(item.command, entry);
      }
    }
  }

  private buildOverrideItems(): ResolvedKeybindingItem[] {
    const overrides: ResolvedKeybindingItem[] = [];
    for (const rule of this.userRules) {
      const parsed = rule.key ? parseUserKeybinding(rule.key, OS) : null;
      const resolved = parsed ? new USLayoutResolvedKeybinding(parsed.chords, OS) : undefined;
      overrides.push(
        new ResolvedKeybindingItem(
          resolved,
          rule.command,
          undefined,
          undefined,
          false,
          null,
          false,
        ),
      );
    }
    return overrides;
  }

  private buildResolver(): KeybindingResolver {
    return new KeybindingResolver(
      this.defaultItems,
      this.buildOverrideItems(),
      () => undefined,
    );
  }

  private refresh(): void {
    this.resolver = this.buildResolver();
    this.cachedEntries = null;
    this.syncLegacyStorage();
    for (const listener of this.listeners) {
      listener();
    }
  }

  private syncLegacyStorage(): void {
    if (typeof window === "undefined") return;
    try {
      const snapshot = this.getEntries()
        .filter((e) => e.label.trim().length > 0)
        .map((e) => ({ key: e.label, action: e.title }));
      window.localStorage.setItem(LEGACY_SHORTCUTS_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore storage failures
    }
  }

  private persistUserRules(rules: UserKeybindingRule[]): void {
    this.userRules = rules;
    writeLocalUserRules(rules);
    this.refresh();
    void this.persistToSqlite(rules);
  }

  private async persistToSqlite(rules: readonly UserKeybindingRule[]): Promise<void> {
    if (typeof window === "undefined") return;
    try {
      const api = (window as { api?: { invoke?: (channel: string, payload?: unknown) => Promise<unknown> } }).api;
      if (!api?.invoke) return;
      await api.invoke("storage:renderer-write", {
        namespace: PERSIST_NAMESPACE,
        key: PERSIST_KEY,
        value: rules,
      });
    } catch {
      // safe fallback when preload bridge is absent in tests
    }
  }

  private async hydrateFromSqlite(): Promise<void> {
    if (this.hydratedSqlite || typeof window === "undefined") return;
    this.hydratedSqlite = true;
    try {
      const api = (window as { api?: { invoke?: (channel: string, payload?: unknown) => Promise<unknown> } }).api;
      if (!api?.invoke) return;
      const res = await api.invoke("storage:renderer-read", {
        namespace: PERSIST_NAMESPACE,
        key: PERSIST_KEY,
      });
      if (!isRecord(res) || !res.ok || !isRecord(res.value)) return;
      const value = res.value.value;
      if (!Array.isArray(value)) return;
      const valid = value.filter(
        (item): item is UserKeybindingRule =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as UserKeybindingRule).command === "string" &&
          typeof (item as UserKeybindingRule).key === "string",
      );
      if (JSON.stringify(valid) !== JSON.stringify(this.userRules)) {
        this.userRules = valid;
        writeLocalUserRules(valid);
        this.refresh();
      }
    } catch {
      // safe fallback when storage bridge is unavailable
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  lookupItem(commandId: string): ResolvedKeybindingItem | null {
    const primary = this.resolver.lookupPrimaryKeybinding(commandId, NULL_CONTEXT);
    if (primary) return primary;
    const all = this.resolver.getKeybindings();
    for (let i = all.length - 1; i >= 0; i--) {
      if (all[i]?.command === commandId) return all[i]!;
    }
    return null;
  }

  lookupShortcutLabel(commandId: string): string | undefined {
    const desc = this.catalogByCommand.get(commandId);
    if (desc && !desc.editable) return desc.informationalLabel;
    const item = this.lookupItem(commandId);
    const label = item?.resolvedKeybinding?.getLabel();
    return label || undefined;
  }

  lookupUserKey(commandId: string): string | undefined {
    const desc = this.catalogByCommand.get(commandId);
    if (desc && !desc.editable) return undefined;
    const item = this.lookupItem(commandId);
    const key = item?.resolvedKeybinding?.getUserSettingsLabel();
    return key || undefined;
  }

  isCommandUsingCustomKey(commandId: string): boolean {
    const item = this.lookupItem(commandId);
    if (!item) {
      return this.userRules.some((r) => r.command === `-${commandId}`);
    }
    return !item.isDefault;
  }

  isCommandCustomOrUnbound(commandId: string): boolean {
    return this.userRules.some((r) => r.command === commandId || r.command === `-${commandId}`);
  }

  setDynamicCommands(group: string, descriptors: readonly KeybindingCommandDescriptor[]): void {
    const prev = this.dynamicGroups.get(group) ?? [];
    if (
      prev.length === descriptors.length &&
      prev.every((item, idx) => item.id === descriptors[idx]?.id && item.title === descriptors[idx]?.title)
    ) {
      return;
    }
    this.dynamicGroups.set(group, descriptors);
    this.dynamicByCommand.clear();
    for (const items of this.dynamicGroups.values()) {
      for (const desc of items) {
        this.dynamicByCommand.set(desc.id, desc);
      }
    }
    this.cachedEntries = null;
    for (const listener of this.listeners) {
      listener();
    }
  }

  async refreshFromStorage(): Promise<void> {
    this.userRules = readLocalUserRules();
    this.hydratedSqlite = false;
    this.refresh();
    await this.hydrateFromSqlite();
  }

  getEntries(): KeybindingEntryView[] {
    if (this.cachedEntries) return this.cachedEntries;
    const seenIds = new Set<string>();
    const combinedDescriptors: KeybindingCommandDescriptor[] = [];

    const appendDesc = (desc: KeybindingCommandDescriptor) => {
      if (seenIds.has(desc.id)) return;
      seenIds.add(desc.id);
      combinedDescriptors.push(desc);
    };

    for (const desc of WORKBENCH_COMMAND_CATALOG) appendDesc(desc);
    for (const items of this.dynamicGroups.values()) {
      for (const desc of items) appendDesc(desc);
    }
    for (const rule of this.userRules) {
      const cmdId = rule.command.startsWith("-") ? rule.command.slice(1) : rule.command;
      if (seenIds.has(cmdId)) continue;
      const modelId = parseModelCommandId(cmdId);
      if (modelId) appendDesc(describeDynamicModelCommand(modelId));
    }

    this.cachedEntries = combinedDescriptors.map((desc) => {
      const defLabel = this.defaultByCommand.get(desc.id)?.resolvedKeybinding?.getLabel() ?? "";
      if (!desc.editable) {
        return {
          commandId: desc.id,
          title: desc.title,
          category: desc.category,
          description: desc.description,
          keywords: desc.keywords,
          editable: false,
          label: desc.informationalLabel ?? "",
          userKey: "",
          defaultLabel: desc.informationalLabel ?? "",
          source: "builtin",
        };
      }
      const active = this.lookupItem(desc.id);
      const label = active?.resolvedKeybinding?.getLabel() ?? "";
      const userKey = active?.resolvedKeybinding?.getUserSettingsLabel() ?? "";
      const hasOverride = this.isCommandCustomOrUnbound(desc.id);
      const source: KeybindingEntryView["source"] = !label
        ? "unbound"
        : hasOverride || (active && !active.isDefault)
          ? "user"
          : "default";
      return {
        commandId: desc.id,
        title: desc.title,
        category: desc.category,
        description: desc.description,
        keywords: desc.keywords,
        editable: true,
        label,
        userKey,
        defaultLabel: defLabel,
        source,
      };
    });
    return this.cachedEntries;
  }

  findConflicts(chords: readonly KeyCodeChord[], excludeCommandId?: string): KeybindingConflict[] {
    if (chords.length === 0) return [];
    const targetResolved = new USLayoutResolvedKeybinding([...chords], OS);
    const targetDispatch = targetResolved.getDispatchChords().filter((c): c is string => Boolean(c));
    if (targetDispatch.length === 0) return [];

    const seen = new Set<string>();
    const out: KeybindingConflict[] = [];
    for (const item of this.resolver.getKeybindings()) {
      if (!item.command || item.command === excludeCommandId) continue;
      if (item.chords.length === 0) continue;
      const len = Math.min(item.chords.length, targetDispatch.length);
      let prefixMatches = true;
      for (let i = 0; i < len; i++) {
        if (item.chords[i] !== targetDispatch[i]) {
          prefixMatches = false;
          break;
        }
      }
      if (!prefixMatches || seen.has(item.command)) continue;
      seen.add(item.command);
      const desc =
        this.catalogByCommand.get(item.command) ?? this.dynamicByCommand.get(item.command);
      out.push({
        commandId: item.command,
        title: desc?.title ?? item.command,
        category: desc?.category ?? "View",
        label: item.resolvedKeybinding?.getLabel() ?? "",
      });
    }
    return out;
  }

  setUserKeybinding(commandId: string, keySpecOrChords: string | readonly KeyCodeChord[]): void {
    const keySpec =
      typeof keySpecOrChords === "string"
        ? keySpecOrChords.trim().toLowerCase()
        : formatChordsUserSettings(keySpecOrChords, OS).trim().toLowerCase();
    if (!keySpec) return;

    const next = this.userRules.filter(
      (r) => r.command !== commandId && r.command !== `-${commandId}`,
    );
    const defItem = this.defaultByCommand.get(commandId);
    const defKey = defItem?.resolvedKeybinding?.getUserSettingsLabel() ?? "";
    if (defItem && defKey) {
      next.push({ key: defKey, command: `-${commandId}` });
    }
    if (defKey !== keySpec || !defItem) {
      next.push({ key: keySpec, command: commandId });
    } else {
      // Setting exact default restores default cleanly without redundant removal/override
      this.persistUserRules(next.filter((r) => r.command !== `-${commandId}`));
      return;
    }
    this.persistUserRules(next);
  }

  removeKeybinding(commandId: string): void {
    const next = this.userRules.filter(
      (r) => r.command !== commandId && r.command !== `-${commandId}`,
    );
    const defItem = this.defaultByCommand.get(commandId);
    const defKey = defItem?.resolvedKeybinding?.getUserSettingsLabel() ?? "";
    if (defItem && defKey) {
      next.push({ key: defKey, command: `-${commandId}` });
    }
    this.persistUserRules(next);
  }

  resetCommandKeybinding(commandId: string): void {
    const next = this.userRules.filter(
      (r) => r.command !== commandId && r.command !== `-${commandId}`,
    );
    this.persistUserRules(next);
  }

  resetAllKeybindings(): void {
    this.persistUserRules([]);
  }

  getRecordingCommandId(): string | null {
    return this.recordingCommandId;
  }

  isRecording(): boolean {
    return this.recordingCommandId !== null;
  }

  beginRecording(commandId: string): void {
    if (this.recordingCommandId === commandId) return;
    this.recordingCommandId = commandId;
    for (const listener of this.listeners) {
      listener();
    }
  }

  endRecording(commandId?: string): void {
    if (this.recordingCommandId === null) return;
    if (commandId !== undefined && this.recordingCommandId !== commandId) return;
    this.recordingCommandId = null;
    for (const listener of this.listeners) {
      listener();
    }
  }

  registerHandler(
    commandId: string,
    handler: KeybindingCommandHandler,
    when?: () => boolean,
  ): () => void {
    const entry: RegisteredHandler = {
      id: this.nextHandlerId++,
      commandId,
      handler,
      when,
    };
    this.handlers.push(entry);
    return () => {
      const idx = this.handlers.findIndex((h) => h.id === entry.id);
      if (idx !== -1) this.handlers.splice(idx, 1);
    };
  }

  hasActiveHandler(commandId: string): boolean {
    for (let i = this.handlers.length - 1; i >= 0; i--) {
      const entry = this.handlers[i]!;
      if (entry.commandId !== commandId) continue;
      if (!entry.when || entry.when()) return true;
    }
    return false;
  }

  executeCommand(commandId: string): boolean {
    for (let i = this.handlers.length - 1; i >= 0; i--) {
      const entry = this.handlers[i]!;
      if (entry.commandId !== commandId) continue;
      if (entry.when && !entry.when()) continue;
      const result = entry.handler();
      if (result === false) continue;
      return true;
    }
    return false;
  }

  resolve(currentChords: string[], keypress: string): ResultKind {
    return this.resolver.resolve(NULL_CONTEXT, currentChords, keypress);
  }

  findSingleChordCommand(keypress: string): string | null {
    const entries = this.resolver.getKeybindings();
    for (let i = entries.length - 1; i >= 0; i--) {
      const item = entries[i]!;
      if (item.chords.length === 1 && item.chords[0] === keypress && item.command) {
        if (this.hasActiveHandler(item.command)) return item.command;
      }
    }
    return null;
  }

  eventToDispatchChord(event: KeyboardEvent): { dispatchChord: string; label: string } | null {
    const chord = chordFromKeyboardEvent(event);
    if (!chord) return null;
    const resolved = new USLayoutResolvedKeybinding([chord], OS);
    const [dispatch] = resolved.getDispatchChords();
    const label = resolved.getLabel();
    if (!dispatch || !label) return null;
    return { dispatchChord: dispatch, label };
  }
}

export const workbenchKeybindingService = new KeybindingStoreImpl();
