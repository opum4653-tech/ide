/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/nls.messages.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

export interface ILocalizeInfo {
  readonly key: string;
  readonly comment: string[];
}

export interface ILocalizedString {
  readonly original: string;
  readonly value: string;
}

export interface INLSConfiguration {
  readonly userLocale: string;
  readonly osLocale: string;
  readonly resolvedLanguage: string;
  readonly availableLanguages: Record<string, string>;
}

const DEFAULT_LANGUAGE = "en";

const globalNlsState = globalThis as typeof globalThis & {
  _NINIDE_NLS_MESSAGES?: Record<string, string>;
  _NINIDE_NLS_LANGUAGE?: string;
};

export function format(message: string, args: unknown[]): string {
  if (args.length === 0) return message;
  return message.replace(/\{(\d+)\}/g, (match, index) => {
    const idx = Number(index);
    return Number.isInteger(idx) && idx >= 0 && idx < args.length ? String(args[idx]) : match;
  });
}

export function setNLSMessages(messages: Record<string, string>, language = DEFAULT_LANGUAGE): void {
  globalNlsState._NINIDE_NLS_MESSAGES = messages;
  globalNlsState._NINIDE_NLS_LANGUAGE = language;
}

export function getNLSMessages(): Record<string, string> | undefined {
  return globalNlsState._NINIDE_NLS_MESSAGES;
}

export function getNLSLanguage(): string {
  return globalNlsState._NINIDE_NLS_LANGUAGE ?? DEFAULT_LANGUAGE;
}

function resolveKey(data: ILocalizeInfo | string): string {
  return typeof data === "string" ? data : data.key;
}

export function localize(data: ILocalizeInfo | string, message: string, ...args: unknown[]): string {
  const key = resolveKey(data);
  const messages = getNLSMessages();
  const template = messages && Object.prototype.hasOwnProperty.call(messages, key) ? messages[key] : message;
  return format(template, args);
}

export function localize2(data: ILocalizeInfo | string, originalMessage: string, ...args: unknown[]): ILocalizedString {
  const original = format(originalMessage, args);
  const key = resolveKey(data);
  const messages = getNLSMessages();
  const value =
    messages && Object.prototype.hasOwnProperty.call(messages, key)
      ? format(messages[key], args)
      : original;
  return { value, original };
}
