/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { safeStorage } from "electron";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { vaultDir } from "@app/storage";

interface SecretVaultEntry {
  encrypted: boolean;
  value: string;
  updatedAt: string;
}

const VAULT_FILE = "sessionSecrets.json";

function sanitizeSecretKey(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 96);
  if (!cleaned) {
    throw new Error("Secret key is required");
  }
  return cleaned;
}

/**
 * Persist a user-supplied secret into encrypted OS storage inside `vaultDir()`.
 * Returns only safe metadata so secret plaintext never enters LLM transcripts.
 */
export async function saveVaultSecret(
  rawKey: string,
  rawValue: string,
): Promise<{ ok: true; key: string; encrypted: boolean }> {
  const key = sanitizeSecretKey(rawKey);
  const dir = vaultDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const filePath = join(dir, VAULT_FILE);

  let existing: Record<string, SecretVaultEntry> = {};
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, SecretVaultEntry>;
    if (parsed && typeof parsed === "object") existing = parsed;
  } catch {
    existing = {};
  }

  const canEncrypt = safeStorage.isEncryptionAvailable();
  const storedValue = canEncrypt
    ? safeStorage.encryptString(rawValue).toString("base64")
    : rawValue;

  existing[key] = {
    encrypted: canEncrypt,
    value: storedValue,
    updatedAt: new Date().toISOString(),
  };

  await writeFile(filePath, `${JSON.stringify(existing, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });

  process.env[key] = rawValue;
  return { ok: true, key, encrypted: canEncrypt };
}
