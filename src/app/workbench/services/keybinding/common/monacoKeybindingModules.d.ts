/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare module "monaco-editor/esm/vs/base/common/platform" {
  export type OperatingSystem = 1 | 2 | 3;
  export const OS: OperatingSystem;
  export const isWindows: boolean;
  export const isMacintosh: boolean;
  export const isLinux: boolean;
}

declare module "monaco-editor/esm/vs/base/common/keyCodes" {
  export const IMMUTABLE_CODE_TO_KEY_CODE: number[];
  export function KeyChord(firstPart: number, secondPart: number): number;
  export namespace KeyCodeUtils {
    export function toString(keyCode: number): string;
    export function fromString(key: string): number;
    export function toUserSettingsUS(keyCode: number): string;
    export function toUserSettingsGeneral(keyCode: number): string;
    export function fromUserSettings(key: string): number;
    export function toElectronAccelerator(keyCode: number): string | null;
  }
}

declare module "monaco-editor/esm/vs/base/common/keybindings" {
  import type { OperatingSystem } from "monaco-editor/esm/vs/base/common/platform";

  export class KeyCodeChord {
    readonly ctrlKey: boolean;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
    readonly metaKey: boolean;
    readonly keyCode: number;
    constructor(
      ctrlKey: boolean,
      shiftKey: boolean,
      altKey: boolean,
      metaKey: boolean,
      keyCode: number,
    );
    equals(other: unknown): boolean;
    isModifierKey(): boolean;
    isDuplicateModifierCase(): boolean;
  }

  export class Keybinding {
    readonly chords: KeyCodeChord[];
    constructor(chords: KeyCodeChord[]);
  }

  export class ResolvedChord {
    readonly ctrlKey: boolean;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
    readonly metaKey: boolean;
    readonly keyLabel: string | null;
    readonly keyAriaLabel: string | null;
  }

  export abstract class ResolvedKeybinding {
    abstract getLabel(): string | null;
    abstract getAriaLabel(): string | null;
    abstract getElectronAccelerator(): string | null;
    abstract getUserSettingsLabel(): string | null;
    abstract hasMultipleChords(): boolean;
    abstract getChords(): ResolvedChord[];
    abstract getDispatchChords(): (string | null)[];
    abstract getSingleModifierDispatchChords(): (string | null)[];
  }

  export function decodeKeybinding(keybinding: number | number[], OS: OperatingSystem): Keybinding | null;
  export function createSimpleKeybinding(keybinding: number, OS: OperatingSystem): KeyCodeChord;
}

declare module "monaco-editor/esm/vs/base/browser/keyboardEvent" {
  import type { KeyCodeChord } from "monaco-editor/esm/vs/base/common/keybindings";

  export class StandardKeyboardEvent {
    readonly browserEvent: KeyboardEvent;
    readonly ctrlKey: boolean;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
    readonly metaKey: boolean;
    readonly keyCode: number;
    readonly code: string;
    constructor(source: KeyboardEvent);
    preventDefault(): void;
    stopPropagation(): void;
    toKeyCodeChord(): KeyCodeChord;
    equals(other: number): boolean;
  }
}

declare module "monaco-editor/esm/vs/editor/common/standalone/standaloneEnums" {
  export enum KeyCode {
    DependsOnKbLayout = -1,
    Unknown = 0,
    Backspace = 1,
    Tab = 2,
    Enter = 3,
    Shift = 4,
    Ctrl = 5,
    Alt = 6,
    PauseBreak = 7,
    CapsLock = 8,
    Escape = 9,
    Space = 10,
    PageUp = 11,
    PageDown = 12,
    End = 13,
    Home = 14,
    LeftArrow = 15,
    UpArrow = 16,
    RightArrow = 17,
    DownArrow = 18,
    Insert = 19,
    Delete = 20,
    Digit0 = 21,
    Digit1 = 22,
    Digit2 = 23,
    Digit3 = 24,
    Digit4 = 25,
    Digit5 = 26,
    Digit6 = 27,
    Digit7 = 28,
    Digit8 = 29,
    Digit9 = 30,
    KeyA = 31,
    KeyB = 32,
    KeyC = 33,
    KeyD = 34,
    KeyE = 35,
    KeyF = 36,
    KeyG = 37,
    KeyH = 38,
    KeyI = 39,
    KeyJ = 40,
    KeyK = 41,
    KeyL = 42,
    KeyM = 43,
    KeyN = 44,
    KeyO = 45,
    KeyP = 46,
    KeyQ = 47,
    KeyR = 48,
    KeyS = 49,
    KeyT = 50,
    KeyU = 51,
    KeyV = 52,
    KeyW = 53,
    KeyX = 54,
    KeyY = 55,
    KeyZ = 56,
    Meta = 57,
    ContextMenu = 58,
    F1 = 59,
    F2 = 60,
    F3 = 61,
    F4 = 62,
    F5 = 63,
    F6 = 64,
    F7 = 65,
    F8 = 66,
    F9 = 67,
    F10 = 68,
    F11 = 69,
    F12 = 70,
    Semicolon = 85,
    Equal = 86,
    Comma = 87,
    Minus = 88,
    Period = 89,
    Slash = 90,
    Backquote = 91,
    BracketLeft = 92,
    Backslash = 93,
    BracketRight = 94,
    Quote = 95,
  }
}

declare module "monaco-editor/esm/vs/platform/keybinding/common/usLayoutResolvedKeybinding" {
  import type { KeyCodeChord, ResolvedKeybinding } from "monaco-editor/esm/vs/base/common/keybindings";
  import type { OperatingSystem } from "monaco-editor/esm/vs/base/common/platform";

  export class USLayoutResolvedKeybinding extends ResolvedKeybinding {
    constructor(chords: KeyCodeChord[], os: OperatingSystem);
    static getDispatchStr(chord: KeyCodeChord): string | null;
    getLabel(): string | null;
    getAriaLabel(): string | null;
    getElectronAccelerator(): string | null;
    getUserSettingsLabel(): string | null;
    hasMultipleChords(): boolean;
    getChords(): import("monaco-editor/esm/vs/base/common/keybindings").ResolvedChord[];
    getDispatchChords(): (string | null)[];
    getSingleModifierDispatchChords(): (string | null)[];
  }
}

declare module "monaco-editor/esm/vs/platform/keybinding/common/resolvedKeybindingItem" {
  import type { ResolvedKeybinding } from "monaco-editor/esm/vs/base/common/keybindings";
  import type { ContextKeyExpression } from "monaco-editor/esm/vs/platform/contextkey/common/contextkey";

  export class ResolvedKeybindingItem {
    readonly resolvedKeybinding: ResolvedKeybinding | undefined;
    readonly chords: string[];
    readonly bubble: boolean;
    readonly command: string | null;
    readonly commandArgs: unknown;
    readonly when: ContextKeyExpression | undefined;
    readonly isDefault: boolean;
    readonly extensionId: string | null;
    readonly isBuiltinExtension: boolean;
    constructor(
      resolvedKeybinding: ResolvedKeybinding | undefined,
      command: string | null,
      commandArgs: unknown,
      when: ContextKeyExpression | undefined,
      isDefault: boolean,
      extensionId: string | null,
      isBuiltinExtension: boolean,
    );
  }
}

declare module "monaco-editor/esm/vs/platform/keybinding/common/keybindingsRegistry" {
  import type { Keybinding } from "monaco-editor/esm/vs/base/common/keybindings";
  import type { ContextKeyExpression } from "monaco-editor/esm/vs/platform/contextkey/common/contextkey";

  export interface IKeybindingItem {
    keybinding: Keybinding | null;
    command: string;
    commandArgs?: unknown;
    when: ContextKeyExpression | undefined;
    weight1: number;
    weight2: number;
    extensionId: string | null;
    isBuiltinExtension: boolean;
  }

  export interface IKeybindingRule {
    id: string;
    weight: number;
    when?: ContextKeyExpression;
    primary?: number;
    secondary?: number[];
    win?: { primary?: number; secondary?: number[] };
    linux?: { primary?: number; secondary?: number[] };
    mac?: { primary?: number; secondary?: number[] };
    args?: unknown;
  }

  export const KeybindingsRegistry: {
    registerKeybindingRule(rule: IKeybindingRule): { dispose(): void };
    getDefaultKeybindings(): IKeybindingItem[];
  };
}

declare module "monaco-editor/esm/vs/platform/keybinding/common/keybindingResolver" {
  import type { ResolvedKeybindingItem } from "monaco-editor/esm/vs/platform/keybinding/common/resolvedKeybindingItem";
  import type { ContextKeyExpression, IContext } from "monaco-editor/esm/vs/platform/contextkey/common/contextkey";

  export const NoMatchingKb: { readonly kind: 0 };

  export type ResultKind =
    | { readonly kind: 0 }
    | { readonly kind: 1 }
    | { readonly kind: 2; readonly commandId: string | null; readonly commandArgs: unknown; readonly isBubble: boolean };

  export class KeybindingResolver {
    constructor(
      defaultKeybindings: ResolvedKeybindingItem[],
      overrides: ResolvedKeybindingItem[],
      log: (str: string) => void,
    );
    getKeybindings(): ResolvedKeybindingItem[];
    lookupPrimaryKeybinding(commandId: string, context: { contextMatchesRules(rules: ContextKeyExpression | undefined): boolean }): ResolvedKeybindingItem | null;
    resolve(context: IContext, currentChords: string[], keypress: string): ResultKind;
  }
}

declare module "monaco-editor/esm/vs/platform/commands/common/commands" {
  export interface ICommand {
    id: string;
    handler: (accessor: unknown, ...args: unknown[]) => unknown;
  }

  export const CommandsRegistry: {
    registerCommand(id: string, handler: (...args: unknown[]) => unknown): { dispose(): void };
    getCommand(id: string): ICommand | undefined;
    getCommands(): Map<string, ICommand>;
  };
}

declare module "monaco-editor/esm/vs/platform/contextkey/common/contextkey" {
  export interface IContext {
    getValue<T = unknown>(key: string): T | undefined;
  }

  export interface ContextKeyExpression {
    evaluate(context: IContext): boolean;
    serialize(): string;
    substituteConstants(): ContextKeyExpression | undefined;
    readonly type: number;
  }

  export const ContextKeyExpr: {
    true(): ContextKeyExpression;
    false(): ContextKeyExpression;
  };
}

declare module "monaco-editor/esm/vs/base/common/filters" {
  export interface IMatch {
    start: number;
    end: number;
  }
  export type IFilter = (word: string, wordToMatchAgainst: string) => IMatch[] | null;
  export function or(...filter: IFilter[]): IFilter;
  export function matchesPrefix(word: string, wordToMatchAgainst: string): IMatch[] | null;
  export function matchesContiguousSubString(word: string, wordToMatchAgainst: string): IMatch[] | null;
  export function matchesWords(word: string, wordToMatchAgainst: string): IMatch[] | null;
}
