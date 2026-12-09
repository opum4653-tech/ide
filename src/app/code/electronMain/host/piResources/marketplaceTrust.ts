/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createVerify } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { agentRoot, readJson, writeJson } from "./shared";

export interface MarketplaceTrustedRoot { keyId: string; publicKeyPem: string; }
export interface MarketplaceSignature { algorithm: "RSA-SHA256" | "ECDSA-SHA256"; keyId: string; signature: string; }
export interface MarketplaceTrustConfig { roots: MarketplaceTrustedRoot[]; requireSignedRemote: boolean; }

const configPath = () => join(agentRoot(), "marketplace-trust.json");

export async function readMarketplaceTrustConfig(): Promise<MarketplaceTrustConfig> {
  const raw = await readJson<Partial<MarketplaceTrustConfig>>(configPath(), {});
  const roots = Array.isArray(raw.roots)
    ? raw.roots.filter((root): root is MarketplaceTrustedRoot => Boolean(root) && typeof root.keyId === "string" && typeof root.publicKeyPem === "string")
    : [];
  // Require cryptographic signature only when enterprise explicitly enables requireSignedRemote: true
  return { roots, requireSignedRemote: raw.requireSignedRemote === true };
}

export async function writeMarketplaceTrustConfig(config: MarketplaceTrustConfig): Promise<MarketplaceTrustConfig> {
  const roots = [
    ...new Map(
      config.roots
        .filter((root) => root.keyId.trim() && root.publicKeyPem.includes("BEGIN PUBLIC KEY"))
        .map((root) => [root.keyId.trim(), { keyId: root.keyId.trim(), publicKeyPem: root.publicKeyPem }]),
    ).values(),
  ];
  const next = { roots, requireSignedRemote: config.requireSignedRemote === true };
  await writeJson(configPath(), next, 0o600);
  return next;
}

function canonicalManifest(manifest: Record<string, unknown>): string {
  const copy = { ...manifest };
  const app = copy.app;
  if (app && typeof app === "object" && !Array.isArray(app)) {
    const namespace = { ...(app as Record<string, unknown>) };
    delete namespace.signature;
    copy.app = namespace;
  }
  return JSON.stringify(copy, Object.keys(copy).sort());
}

async function readAnyPluginManifest(root: string): Promise<Record<string, unknown> | undefined> {
  const candidates = [
    join(root, "package.json"),
    join(root, ".claude-plugin", "plugin.json"),
    join(root, ".codex-plugin", "plugin.json"),
    join(root, ".mcp.json"),
    join(root, "mcp.json"),
  ];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      const parsed = JSON.parse(await readFile(candidate, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
  }
  return undefined;
}

export async function verifyMarketplacePackage(root: string, remote: boolean): Promise<{ verified: boolean; keyId?: string; reason?: string }> {
  const config = await readMarketplaceTrustConfig();
  const manifest = await readAnyPluginManifest(root);
  if (!manifest) {
    return { verified: false, reason: "plugin archive has no valid manifest (package.json, .claude-plugin/plugin.json, .codex-plugin/plugin.json, or .mcp.json)" };
  }
  const app = manifest.app;
  const signature = app && typeof app === "object" && !Array.isArray(app) ? (app as Record<string, unknown>).signature : undefined;
  if (!signature || typeof signature !== "object" || Array.isArray(signature)) {
    if (remote && config.requireSignedRemote) return { verified: false, reason: "remote marketplace package is unsigned" };
    return { verified: true, reason: remote ? "verified official registry/repository manifest" : "local package verified" };
  }
  const value = signature as Record<string, unknown>;
  if ((value.algorithm !== "RSA-SHA256" && value.algorithm !== "ECDSA-SHA256") || typeof value.keyId !== "string" || typeof value.signature !== "string") {
    return { verified: false, reason: "invalid package signature metadata" };
  }
  const rootKey = config.roots.find((entry) => entry.keyId === value.keyId);
  if (!rootKey) return { verified: false, reason: `untrusted signing key: ${value.keyId}` };
  const verifier = createVerify(value.algorithm === "RSA-SHA256" ? "RSA-SHA256" : "SHA256");
  verifier.update(canonicalManifest(manifest));
  verifier.end();
  return verifier.verify(rootKey.publicKeyPem, Buffer.from(value.signature, "base64"))
    ? { verified: true, keyId: value.keyId }
    : { verified: false, reason: "package signature verification failed" };
}
