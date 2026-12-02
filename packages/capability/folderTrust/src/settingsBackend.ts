/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SettingsStore } from "@ninide/storage";
import { dirname, join } from "node:path";
import { mkdirSync } from "node:fs";
import { JsonFolderTrustStore, type FolderTrustEntry, type FolderTrustStore } from "./index";

const NAMESPACE = "folder-trust";

export class SettingsBackendFolderTrustStore implements FolderTrustStore {

  static tryOpen(options: {
    databasePath: string;
    settings: SettingsStore;
    fallbackStoragePath: string;
  }): FolderTrustStore {
    try {
      options.settings.setSchema(NAMESPACE, (value) => {
         
        if (!value || typeof value !== "object") return "folder-trust value must be an object";
        const v = value as { trusted?: unknown; decidedAt?: unknown };
        if (typeof v.trusted !== "boolean") return "folder-trust.trusted must be a boolean";
        if (typeof v.decidedAt !== "string") return "folder-trust.decidedAt must be an ISO timestamp";
        return undefined;
      });
      return new SettingsBackendFolderTrustStore(options.settings, options.fallbackStoragePath);
    } catch {

      return new JsonFolderTrustStore(options.fallbackStoragePath);
    }
  }

  private constructor(
    private readonly settings: SettingsStore,
    private readonly fallbackStoragePath: string,
  ) {}

  list(): FolderTrustEntry[] {
    const entries = this.settings.list(NAMESPACE);
    return entries
      .map((setting) => {
        const value = setting.value as { trusted: boolean; decidedAt: string } | undefined;
        if (!value || typeof value.trusted !== "boolean") return null;
        return { cwd: setting.key, trusted: value.trusted, decidedAt: value.decidedAt };
      })
      .filter((entry): entry is FolderTrustEntry => entry !== null);
  }

  isTrusted(cwd: string): boolean {
    const stored = this.settings.get(NAMESPACE, cwd);
    const value = stored?.value as { trusted: boolean } | undefined;
    return value?.trusted === true;
  }

  grant(cwd: string): FolderTrustEntry {
    const entry: FolderTrustEntry = { cwd, trusted: true, decidedAt: new Date().toISOString() };
    this.settings.set(NAMESPACE, cwd, { trusted: entry.trusted, decidedAt: entry.decidedAt });
    return entry;
  }

  revoke(cwd: string): FolderTrustEntry {
    const entry: FolderTrustEntry = { cwd, trusted: false, decidedAt: new Date().toISOString() };
    this.settings.set(NAMESPACE, cwd, { trusted: entry.trusted, decidedAt: entry.decidedAt });
    return entry;
  }

  respond(cwd: string, trusted: boolean): FolderTrustEntry {
    return trusted ? this.grant(cwd) : this.revoke(cwd);
  }
}
